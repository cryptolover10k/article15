// lib/sandbox/docker.ts — local Docker fallback for lib/sandbox/types.ts.
//
// Runs a throwaway container with no network, matching spec §3.2:
//   docker run --network none --memory 2g --cpus 1 --rm python:3.12-slim
// The container is started detached with `sleep infinity` so the agent can
// run many commands in it with `docker exec`; `--rm` removes it when it is
// stopped, so destroy() is just `docker stop`.
//
// NOTE: proven on the VPS 2026-12-11 (Docker 29.9.2, Ubuntu 24.04):
// `docker run --rm --network none --memory 2g --cpus 1 python:3.12-slim
// python3 -V` → Python 3.12.16; DNS/connect fails inside the container
// (network off confirmed); the seed ads_targeting.dat parsed in the
// container via unknown_sniffer.py recovered exactly 214 labels.
// The first attempt FAILED at `docker cp` because python:3.12-slim has no
// /work — upload() now mkdir -p's the parent dir first (see below).
// Deploy note: this adapter invokes plain `docker`; on the VPS the ubuntu
// user gets "permission denied" on /var/run/docker.sock without sudo, so
// the app host needs docker access (docker group or sudo) arranged at
// deploy time. Docker is still NOT installed on the local dev VM.

import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile as writeLocalFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Sandbox, SandboxProvider } from "./types";

const execFileAsync = promisify(execFile);

/** Spec §3.3: cap agent-written-code output at 200 KB. */
const MAX_OUTPUT_BYTES = 200_000;

class DockerSandbox implements Sandbox {
  readonly id: string;

  constructor(containerId: string) {
    this.id = containerId;
  }

  async upload(localPath: string, remotePath: string): Promise<void> {
    // docker cp fails when the destination's parent directory does not
    // exist ("Could not find the file /work in container") — python:3.12-slim
    // has no /work. The pipeline's first upload is /work/export.zip, so
    // ensure the parent dir exists first. Found by the live VPS test
    // (2026-12-11): without this, the Docker fallback failed at step 1.
    const parent = remotePath.slice(0, remotePath.lastIndexOf("/")) || "/";
    await execFileAsync("docker", ["exec", this.id, "mkdir", "-p", parent]);
    await execFileAsync("docker", ["cp", localPath, `${this.id}:${remotePath}`]);
  }

  async exec(
    cmd: string,
    opts?: { timeoutMs?: number; cwd?: string },
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const args = ["exec"];
    if (opts?.cwd) args.push("-w", opts.cwd);
    args.push(this.id, "sh", "-c", cmd);
    try {
      const { stdout, stderr } = await execFileAsync("docker", args, {
        timeout: opts?.timeoutMs ?? 60_000, // spec §3.3: 60 s per run
        maxBuffer: MAX_OUTPUT_BYTES,
        encoding: "utf8",
      });
      return { stdout, stderr, exitCode: 0 };
    } catch (error) {
      const e = error as { code?: number; stdout?: string; stderr?: string; killed?: boolean };
      if (e.killed) {
        return {
          stdout: e.stdout ?? "",
          stderr: `${e.stderr ?? ""}\n[command killed: timeout after ${opts?.timeoutMs ?? 60_000} ms]`,
          exitCode: 124,
        };
      }
      // A non-zero exit still resolves with stdout/stderr (like the
      // Sandcovery adapter); only a failure to run docker itself throws.
      if (typeof e.code === "number") {
        return { stdout: e.stdout ?? "", stderr: e.stderr ?? "", exitCode: e.code };
      }
      throw error;
    }
  }

  async readFile(remotePath: string, maxBytes = MAX_OUTPUT_BYTES): Promise<string> {
    const { stdout } = await execFileAsync("docker", [
      "exec",
      this.id,
      "cat",
      remotePath,
    ], { maxBuffer: Math.max(maxBytes, 1024 * 1024), encoding: "utf8" });
    return stdout.length > maxBytes ? stdout.slice(0, maxBytes) : stdout;
  }

  async writeFile(remotePath: string, content: string): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), "article15-"));
    try {
      const localPath = join(dir, "file");
      await writeLocalFile(localPath, content, "utf8");
      await this.upload(localPath, remotePath);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  async destroy(): Promise<void> {
    try {
      await execFileAsync("docker", ["stop", this.id]);
    } catch {
      // Already gone (e.g. TTL/container exited on its own): not an error.
    }
  }
}

export class DockerProvider implements SandboxProvider {
  async create(opts: {
    networkDisabled: true;
    cpu?: number;
    memoryMb?: number;
    ttlMinutes: number;
  }): Promise<Sandbox> {
    if (!opts.networkDisabled) {
      throw new Error("Docker fallback always runs with network disabled.");
    }
    const memory = `${opts.memoryMb ?? 2048}m`;
    const cpus = String(opts.cpu ?? 1);
    const { stdout } = await execFileAsync("docker", [
      "run",
      "--network",
      "none",
      "--memory",
      memory,
      "--cpus",
      cpus,
      "--rm",
      "-d",
      "python:3.12-slim",
      "sleep",
      "infinity",
    ]);
    const containerId = stdout.trim();
    if (!containerId) {
      throw new Error("docker run did not return a container id.");
    }
    // ttlMinutes is enforced by the caller (job timeout / destroy in a
    // finally block, spec §3.2); Docker itself has no TTL here.
    return new DockerSandbox(containerId);
  }
}
