// app/api/jobs/[id]/report/route.ts — GET report JSON (spec §6, §8).
//
// Returns the finished Report JSON once the job is done. While the job
// runs, or when it failed, this returns 409 with a plain message —
// never a partial or invented report.

import { NextRequest, NextResponse } from "next/server";
import { getJob } from "@/lib/jobs";

export async function GET(
  _request: NextRequest,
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
  if (job.report) {
    return NextResponse.json(job.report);
  }
  if (job.status === "done") {
    return NextResponse.json(
      {
        error: "The check finished but no report was produced.",
        status: job.status,
      },
      { status: 409 },
    );
  }
  if (job.status === "error") {
    return NextResponse.json(
      {
        error: "The check failed, so there is no report.",
        status: job.status,
      },
      { status: 409 },
    );
  }
  return NextResponse.json(
    {
      error: "The check is still running. The report is not ready yet.",
      status: job.status,
    },
    { status: 409 },
  );
}
