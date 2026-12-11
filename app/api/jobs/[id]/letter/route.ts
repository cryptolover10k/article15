// app/api/jobs/[id]/letter/route.ts — POST the follow-up letter
// (spec §6, §9).
//
// Body: { tone: "neutral" | "firm", include?: string[], name?,
// email?, requestDate?, replyDate? } → { to, subject, body, items }.
// The letter is built deterministically from the report (lib/letter);
// nothing is sent anywhere — the user copies it or opens their own
// email app (spec §7).

import { NextRequest, NextResponse } from "next/server";
import { getJob } from "@/lib/jobs";
import { buildLetter, letterItems, type LetterTone } from "@/lib/letter/template";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const job = getJob(id);
  if (!job) {
    return NextResponse.json(
      {
        error:
          "We couldn't find this check. It may have expired — reports are deleted after 30 minutes to protect your data. Run the check again.",
      },
      { status: 404 },
    );
  }
  if (!job.report) {
    return NextResponse.json(
      {
        error: "The check is still running. The letter is not ready yet.",
        status: job.status,
      },
      { status: 409 },
    );
  }

  const data = (await request.json().catch(() => ({}))) as {
    tone?: unknown;
    include?: unknown;
    name?: unknown;
    email?: unknown;
    requestDate?: unknown;
    replyDate?: unknown;
  };
  const tone: LetterTone = data.tone === "firm" ? "firm" : "neutral";
  if (data.tone !== undefined && data.tone !== "neutral" && data.tone !== "firm") {
    return NextResponse.json(
      { error: "tone must be \"neutral\" or \"firm\"." },
      { status: 400 },
    );
  }
  const include =
    Array.isArray(data.include) &&
    data.include.every((item) => typeof item === "string")
      ? (data.include as string[])
      : undefined;

  const letter = buildLetter(job.report, {
    tone,
    include,
    name: typeof data.name === "string" ? data.name : undefined,
    email: typeof data.email === "string" ? data.email : undefined,
    requestDate:
      typeof data.requestDate === "string" ? data.requestDate : undefined,
    replyDate:
      typeof data.replyDate === "string" ? data.replyDate : undefined,
  });
  return NextResponse.json({
    to: letter.to,
    subject: letter.subject,
    body: letter.body,
    items: letterItems(job.report),
  });
}
