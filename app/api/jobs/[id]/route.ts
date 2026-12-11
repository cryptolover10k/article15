// app/api/jobs/[id]/route.ts — GET job summary, DELETE cancel.
//
// GET is a small addition beyond spec §6 (which lists only
// /events, /report and /letter): the Checking screen and the report
// placeholder need the job's status, company and inventory without
// opening an SSE stream. It returns counts and file paths only —
// never file contents.
//
// DELETE (spec §6): cancel + destroy sandbox + drop job. The job
// record is kept as "cancelled" until it expires so GET can report
// the cancellation instead of a bare 404.


import { NextRequest, NextResponse } from "next/server";
import { cancelJob, getJob } from "@/lib/jobs";

const NOT_FOUND = {
  error:
    "We couldn't find this check. It may have expired — reports are deleted after 30 minutes to protect your data. Run the check again.",
};

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const job = getJob(id);
  if (!job) {
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }
  return NextResponse.json({
    jobId: job.id,
    company: job.company,
    law: job.law,
    status: job.status,
    fileName: job.fileName,
    fileSize: job.fileSize,
    fileCount: job.fileCount,
    folders: job.folders,
    totalUncompressedBytes: job.totalUncompressedBytes,
    currentStep: job.currentStep,
    progress: job.progress,
    error: job.error,
    createdAt: job.createdAt,
    doneAt: job.doneAt,
    // First 50 inventory entries for the report placeholder. Full
    // inventory stays server-side until the report screen needs it.
    inventory: job.inventory.slice(0, 50),
    inventoryTotal: job.inventory.length,
  });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  const cancelled = await cancelJob(id);
  if (!cancelled) {
    return NextResponse.json(NOT_FOUND, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
