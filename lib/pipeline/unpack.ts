// lib/pipeline/unpack.ts — pipeline step 1 (spec §4.1): Unpack.
//
// Creates the sandbox, uploads the ZIP, safety-checks it, unzips it
// inside the sandbox, and inventories the files. Steps 2–5 (sort,
// policy, compare, Article 15 checks) are the agent loop — Milestone 3.
//
// The sandbox is always destroyed in a `finally` block, on cancel and
// on timeout (spec §3.2). Server logs contain step names and counts
// only — never file contents, names, emails or IPs from the export
// (spec §7).

import { rm } from "node:fs/promises";
import { createSandbox } from "@/lib/sandbox";
import type { Sandbox } from "@/lib/sandbox/types";
import { emit, getJob, type Job } from "@/lib/jobs";
import { checkZipFile } from "@/lib/zip-safety";
import { runAgentSteps } from "@/lib/pipeline/agent-steps";

// Timeout is enforced by the sandbox TTL (20 min) and the job's max
// age (25 min, lib/jobs.ts); no separate wall-clock race here, because
// killing the run must not strand a live sandbox.

/** Lists a zip inside the sandbox and re-validates the safety rules
 *  there (defense in depth: the API server checked the same archive
 *  before upload, but the sandbox is the trust boundary for untrusted
 *  input). Prints one JSON line: {count, totalUncompressed} or
 *  {error} with a non-zero exit code. */
const LIST_ZIP_PY = `
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
total = 0
for info in z.infolist():
    name = info.filename.replace("\\\\", "/")
    if name.startswith("/") or ".." in name.split("/"):
        print(json.dumps({"error": "unsafe path: " + info.filename}))
        sys.exit(3)
    total += info.file_size
    if info.file_size > 0 and info.compress_size == 0:
        print(json.dumps({"error": "zero compressed bytes: " + info.filename}))
        sys.exit(3)
    if info.compress_size > 0 and info.file_size / info.compress_size > 200:
        print(json.dumps({"error": "compression ratio over 200:1: " + info.filename}))
        sys.exit(3)
print(json.dumps({"count": len(z.infolist()), "totalUncompressed": total}))
`;

/** Walks /work/export and writes /work/inventory.json:
 *  [{path, size, extension, sniff}] — sniff is the first 200 bytes as
 *  text. Runs only inside the sandbox, Python 3 standard library. */
const INVENTORY_PY = `
import json, os
root = "/work/export"
items = []
for dirpath, dirnames, filenames in os.walk(root):
    dirnames.sort()
    for name in sorted(filenames):
        p = os.path.join(dirpath, name)
        rel = os.path.relpath(p, root)
        try:
            size = os.path.getsize(p)
        except OSError:
            continue
        ext = os.path.splitext(name)[1].lower()
        sniff = ""
        try:
            with open(p, "rb") as f:
                sniff = f.read(200).decode("utf-8", errors="replace")
        except OSError:
            pass
        items.append({"path": rel, "size": size, "extension": ext, "sniff": sniff})
with open("/work/inventory.json", "w", encoding="utf-8") as f:
    json.dump({"fileCount": len(items), "items": items}, f)
print(f"{len(items)} files inventoried")
`;

const MAX_INVENTORY_BYTES = 2_000_000;

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Run step 1 for a job. Fire-and-forget from POST /api/jobs; progress
 *  arrives over SSE and the terminal state lands on the job record. */
export async function runUnpackJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  let sandbox: Sandbox | null = null;

  const step = (label: string, detail: string, progress: number) => {
    job.progress = progress;
    emit(job, {
      type: "step",
      step: 1,
      of: 5,
      label,
      detail,
      progress,
    });
  };
  const log = (verb: string, target: string, result: string) =>
    emit(job, { type: "log", verb, target, result });

  try {
    job.status = "running";
    job.currentStep = 1;
    step(
      "Unpacking your export in a sandbox",
      "Checking the archive is safe to open…",
      5,
    );

    if (!job.tempFilePath) throw new Error("The uploaded file is missing.");
    const safety = await checkZipFile(job.tempFilePath);
    if (!safety.ok) throw new Error(safety.reason);
    log(
      "safety-check",
      job.fileName,
      `${safety.entries.length} files · ${formatBytes(safety.totalUncompressedBytes)} uncompressed · passed`,
    );

    step(
      "Unpacking your export in a sandbox",
      "Creating a throwaway sandbox…",
      8,
    );
    sandbox = await createSandbox({
      networkDisabled: true,
      cpu: 1,
      memoryMb: 2048,
      ttlMinutes: 20,
    });
    job.sandboxId = sandbox.id;
    job.destroySandbox = () => sandbox!.destroy();
    log("sandbox", "throwaway sandbox", "created · network off · 20 min TTL");
    if (job.cancelled) return;

    step(
      "Unpacking your export in a sandbox",
      "Uploading your export…",
      12,
    );
    await sandbox.upload(job.tempFilePath, "/work/export.zip");
    log("upload", job.fileName, `${formatBytes(job.fileSize)} · to /work/export.zip`);
    // The upload now exists only inside the sandbox: drop the spool.
    await rm(job.tempDir ?? "", { recursive: true, force: true });
    job.tempFilePath = undefined;
    job.tempDir = undefined;
    if (job.cancelled) return;

    await sandbox.writeFile("/work/scripts/list_zip.py", LIST_ZIP_PY);
    const listed = await sandbox.exec(
      "python3 /work/scripts/list_zip.py /work/export.zip",
      { timeoutMs: 60_000 },
    );
    const listedJson = safeJsonParse(listed.stdout);
    if (listed.exitCode !== 0 || !listedJson || typeof listedJson.count !== "number") {
      const reason =
        (listedJson && typeof listedJson.error === "string" && listedJson.error) ||
        listed.stderr.slice(0, 200) ||
        "could not list the archive";
      throw new Error(`Could not list the archive inside the sandbox: ${reason}`);
    }
    log("list", "export.zip", `${listedJson.count} files`);

    step(
      "Unpacking your export in a sandbox",
      "Unzipping…",
      16,
    );
    const unzipped = await sandbox.exec(
      "python3 -m zipfile -e /work/export.zip /work/export",
      { timeoutMs: 120_000 },
    );
    if (unzipped.exitCode !== 0) {
      throw new Error(
        `Could not unzip the archive inside the sandbox: ${unzipped.stderr.slice(0, 200)}`,
      );
    }
    log("unzip", "export.zip", `${listedJson.count} files unpacked`);
    if (job.cancelled) return;

    await sandbox.writeFile("/work/scripts/inventory.py", INVENTORY_PY);
    const inventoried = await sandbox.exec(
      "python3 /work/scripts/inventory.py",
      { timeoutMs: 120_000 },
    );
    if (inventoried.exitCode !== 0) {
      throw new Error(
        `Could not inventory the export inside the sandbox: ${inventoried.stderr.slice(0, 200)}`,
      );
    }
    const inventoryText = await sandbox.readFile(
      "/work/inventory.json",
      MAX_INVENTORY_BYTES,
    );
    const inventory = safeJsonParse(inventoryText) as {
      fileCount?: number;
      items?: Job["inventory"];
    } | null;
    if (!inventory || !Array.isArray(inventory.items)) {
      throw new Error("The sandbox inventory could not be read back.");
    }
    job.inventory = inventory.items;
    job.fileCount = inventory.items.length;
    job.folders = new Set(
      inventory.items.map((item) => item.path.split("/").slice(0, -1).join("/")),
    ).size;
    log(
      "inventory",
      `${job.fileCount} files`,
      `${job.folders} folders · ${formatBytes(job.totalUncompressedBytes)}`,
    );
    if (job.cancelled) return;

    // Step 1 done. Steps 2–5 (sort, policy, compare, checks) run next,
    // in the SAME sandbox — it is destroyed by the finally block below,
    // never left running.
    job.currentStep = 1;
    job.progress = 20;
    step(
      `Unpacked ${job.fileCount} files in a sandbox`,
      "Unpack complete. Sorting your data…",
      20,
    );
    if (job.cancelled) return;
    await runAgentSteps(job, sandbox);
    if (job.cancelled) return;
    job.status = "done";
    job.doneAt = Date.now();
    emit(job, { type: "report", jobId: job.id, report: job.report });
    emit(job, { type: "done", jobId: job.id, fileCount: job.fileCount });
  } catch (error) {
    if (job.cancelled) {
      // Cancelled mid-step: the finally block cleans up; no error event.
      job.status = "cancelled";
      return;
    }
    const message =
      error instanceof Error ? error.message : "The check failed.";
    // Never leak file contents into the error: messages above contain
    // step names, counts and sandbox stderr (first 200 chars) only.
    job.status = "error";
    job.error = message;
    job.doneAt = Date.now();
    emit(job, { type: "error", message });
  } finally {
    if (sandbox) {
      try {
        await sandbox.destroy();
      } catch {
        // Already gone: not an error.
      }
    }
    job.destroySandbox = undefined;
    job.sandboxId = undefined;
    if (job.tempDir) {
      await rm(job.tempDir, { recursive: true, force: true }).catch(() => {});
      job.tempFilePath = undefined;
      job.tempDir = undefined;
    }
    // Timeout is enforced by the sandbox TTL (20 min) and the job's
    // max age (25 min, lib/jobs.ts); no separate wall-clock race here
    // because killing the run must not strand a live sandbox.
  }
}

function safeJsonParse(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}
