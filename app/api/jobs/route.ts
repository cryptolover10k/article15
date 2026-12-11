// app/api/jobs/route.ts — POST /api/jobs (spec §6).
//
// multipart: file (zip) | sample=true (Tunewave seed), company,
// policyUrl?, law (gdpr|ukgdpr|ccpa; "unsure" maps to gdpr for v1).
// Returns { jobId } and starts the unpack pipeline in the background;
// progress arrives over GET /api/jobs/:id/events (SSE).
//
// Upload handling: the file is streamed to a temp file on disk and
// deleted once it is inside the sandbox — it is never buffered whole
// in memory by our code, and never logged or served. Known limitation:
// Next's request.formData() parses the multipart body itself, so the
// runtime holds the upload during parsing; a future iteration could
// use a raw body parser for true zero-copy streaming. The cap is
// NEXT_PUBLIC_MAX_UPLOAD_MB (default 2 GB, spec §6) — see
// lib/upload-limits.ts. On Vercel the platform itself rejects bodies
// over 4.5 MB before our code runs, so a Vercel deployment sets the
// cap to 4 MB (docs/DEPLOY.md).
//
// One job per browser session at a time (spec §6), enforced with an
// httpOnly `article15-job` cookie: a second POST while a job is
// running returns 409 with the running jobId.


import { copyFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { existsSync } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { NextRequest, NextResponse } from "next/server";
import { createJob, getJob, type Law } from "@/lib/jobs";
import { maxUploadBytes, maxUploadLabel } from "@/lib/upload-limits";
import { checkZipFile } from "@/lib/zip-safety";
import { runUnpackJob } from "@/lib/pipeline/unpack";

// Longest the job-start + pipeline invocation may run on the host:
// 300 s is the Vercel Fluid Compute ceiling on Hobby and the default
// on Pro (see docs/DEPLOY.md). The agent loop's own wall clock is
// 6 minutes, so a full agent run can still be cut off on Hobby —
// raise this (Pro: up to 800 s) rather than the loop limit.
export const maxDuration = 300;

const SEED_ZIP = join(process.cwd(), "seed", "tunewave_export.zip");

function badRequest(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const existingId = request.cookies.get("article15-job")?.value;
  if (existingId) {
    const existing = getJob(existingId);
    if (
      existing &&
      (existing.status === "created" || existing.status === "running")
    ) {
      return NextResponse.json(
        { error: "A check is already running.", jobId: existing.id },
        { status: 409 },
      );
    }
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return badRequest("Could not read the upload.");
  }

  const company = String(form.get("company") ?? "").trim();
  const lawRaw = String(form.get("law") ?? "gdpr");
  const law: Law =
    lawRaw === "ukgdpr" ? "ukgdpr" : lawRaw === "ccpa" ? "ccpa" : "gdpr";
  const policyUrl = String(form.get("policyUrl") ?? "").trim() || undefined;
  const sample = form.get("sample") === "true";

  if (!company) {
    return badRequest("Tell us which company sent the export.");
  }
  if (policyUrl && !/^https?:\/\//i.test(policyUrl)) {
    return badRequest("The privacy policy link must start with http:// or https://.");
  }

  const dir = await mkdtemp(join(tmpdir(), "article15-upload-"));
  const tempPath = join(dir, "export.zip");
  const cleanup = () => rm(dir, { recursive: true, force: true }).catch(() => {});
  const fail = async (message: string): Promise<NextResponse> => {
    await cleanup();
    return badRequest(message);
  };
  let fileName: string;
  let fileSize: number;
  try {
    if (sample) {
      if (!existsSync(SEED_ZIP)) {
        return fail(
          "The sample export has not been generated yet. Run npm run seed first.",
        );
      }
      await copyFile(SEED_ZIP, tempPath);
      fileName = "tunewave_export.zip";
      fileSize = (await stat(tempPath)).size;
    } else {
      const file = form.get("file");
      if (!(file instanceof File)) {
        return fail("Choose a .zip export to check.");
      }
      if (!file.name.toLowerCase().endsWith(".zip")) {
        return fail(
          "That file isn't a .zip we can open safely. We can only open .zip exports.",
        );
      }
      if (file.size > maxUploadBytes()) {
        return fail(
          `That file isn't a .zip we can open safely. Exports must be ${maxUploadLabel()} or smaller.`,
        );
      }
      fileName = file.name;
      fileSize = file.size;
      // Stream the upload to disk without buffering it in memory.
      // pipeline() accepts an async iterable source; the web
      // ReadableStream is one at runtime (cast for the TS DOM types).
      await pipeline(
        file.stream() as unknown as AsyncIterable<Uint8Array>,
        createWriteStream(tempPath),
      );
    }

    // Zip safety (spec §3.3) before any sandbox work. A failure here
    // deletes the spool and returns 400 — nothing is uploaded.
    let safety;
    try {
      safety = await checkZipFile(tempPath);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "That file isn't a .zip we can open safely.";
      return fail(message);
    }
    if (!safety.ok) return fail(safety.reason);

    const job = createJob({
      company,
      law,
      policyUrl,
      fileName,
      fileSize,
      tempFilePath: tempPath,
      tempDir: dir,
      totalUncompressedBytes: safety.totalUncompressedBytes,
    });

    // Fire and forget — progress arrives over SSE.
    void runUnpackJob(job.id);

    const response = NextResponse.json({ jobId: job.id }, { status: 201 });
    response.cookies.set("article15-job", job.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 30 * 60,
    });
    return response;
  } catch (error) {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    const message =
      error instanceof Error ? error.message : "The upload failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
