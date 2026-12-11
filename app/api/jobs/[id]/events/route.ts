// app/api/jobs/[id]/events/route.ts — GET SSE stream (spec §6).
//
// Event types: step, log, agent_parser, report, error, done.
// The full event history is replayed first (so a late joiner — e.g.
// a page refresh mid-check — sees everything), then live events
// follow. Each event carries `seq`; events are de-duplicated by seq
// so an event emitted during the replay is never sent twice, and the
// Checking screen can de-duplicate across EventSource reconnects.
// The stream closes after a terminal event (done / error).


import { NextRequest } from "next/server";
import { getJob, subscribe, type JobEvent } from "@/lib/jobs";

// The SSE stream stays open for the whole check, so this route needs
// the same duration budget as POST /api/jobs (300 s is the Vercel
// Fluid Compute ceiling on Hobby and the default on Pro —
// see docs/DEPLOY.md). The duration clock includes streamed
// responses, so a job that runs longer is cut off mid-stream.
export const maxDuration = 300;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const job = getJob(id);
  if (!job) {
    return Response.json(
      {
        error:
          "We couldn't find this check. It may have expired — reports are deleted after 30 minutes to protect your data. Run the check again.",
      },
      { status: 404 },
    );
  }

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      let lastSeq = -1;
      let closed = false;

      const send = (event: JobEvent) => {
        if (closed || event.seq <= lastSeq) return;
        lastSeq = event.seq;
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
          );
        } catch {
          closed = true;
          return;
        }
        if (event.type === "done" || event.type === "error") {
          closed = true;
          unsubscribe();
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        }
      };

      // Subscribe first, then replay: an event emitted between the
      // two is delivered live and skipped in the replay by seq.
      // `send` only runs after this line, so the const is initialised
      // by the time the closure reads it.
      const unsubscribe = subscribe(job, send);
      for (const event of [...job.events]) send(event);

      request.signal.addEventListener("abort", () => {
        closed = true;
        unsubscribe();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      });
    },
    cancel() {
      // The abort listener above handles teardown; nothing extra here.
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
