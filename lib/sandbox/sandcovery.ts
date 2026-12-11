// lib/sandbox/sandcovery.ts — Sandcovery adapter for lib/sandbox/types.ts.
//
// Real SDK, verified against @sandcovery/sdk 0.43.0 (npm) and the docs at
// https://www.sandcovery.com/docs/quickstart and
// https://www.sandcovery.com/docs/sdks (read 2026-12-11):
//   npm install @sandcovery/sdk        (needs Node.js >= 24.14)
//   import { Sandcovery } from "@sandcovery/sdk";
//   const sandcovery = new Sandcovery();   // reads SANDCOVERY_API_KEY from env
//   const sandbox = await sandcovery.sandboxes.create({
//     slug: "sandcovery/2x4:cheapest", ttl_seconds: 300,
//     egress: { mode: "deny_all" },
//   });
//   await sandcovery.sandboxes.exec(sandbox.id, { command: "uname -a" });
//     -> { exit_code, stdout, stderr, duration_ms } (default timeout 300 s;
//        timeout_seconds is a field on the exec request)
//   await sandcovery.sandboxes.writeFile(sandbox.id, "/root/notes.txt", "hello\n");
//   const bytes = await sandcovery.sandboxes.readFile(sandbox.id, "/root/notes.txt");
//     -> Uint8Array
//   await sandcovery.sandboxes.destroy(sandbox.id);
//   // also: execStream (async generator of stdout/stderr/exit events),
//   // listFiles, uploadDir, downloadDir.
//
// TODO: needs SANDCOVERY_API_KEY. There is no key in this repo or env yet —
// the team must claim the 750 free vCPU-hours and create a key in the
// dashboard at https://www.sandcovery.com/app, then set SANDCOVERY_API_KEY.
// Until then this adapter throws a clear error on create() and the Docker
// fallback (lib/sandbox/docker.ts) is the default provider (see index.ts).
// This adapter has NOT been run live against the Sandcovery API yet.

import { readFile as readLocalFile } from "node:fs/promises";
import { Sandcovery } from "@sandcovery/sdk";
import type { Sandbox, SandboxProvider } from "./types";

const DEFAULT_CPU = 1;
const DEFAULT_MEMORY_MB = 2048;

/** Map cpu/memory to a Sandcovery slug, "<provider>/<vcpu>x<memory_gib>". */
function slugFor(cpu: number, memoryMb: number): string {
  const gib = Math.max(1, Math.ceil(memoryMb / 1024));
  return `sandcovery/${cpu}x${gib}:cheapest`;
}

class SandcoverySandbox implements Sandbox {
  readonly id: string;
  private readonly client: Sandcovery;

  constructor(client: Sandcovery, id: string) {
    this.client = client;
    this.id = id;
  }

  async upload(localPath: string, remotePath: string): Promise<void> {
    // writeFile takes one file per call; the API caps a single file write
    // at 100 MiB. Uploads larger than that must be split (TODO, Milestone 2:
    // chunked upload via uploadDir for big exports).
    const bytes = await readLocalFile(localPath);
    if (bytes.length > 100 * 1024 * 1024) {
      throw new Error(
        `Sandcovery writeFile caps a single file at 100 MiB; ${localPath} is ${bytes.length} bytes. Chunked upload is not implemented yet.`,
      );
    }
    await this.client.sandboxes.writeFile(this.id, remotePath, bytes);
  }

  async exec(
    cmd: string,
    opts?: { timeoutMs?: number; cwd?: string },
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const result = await this.client.sandboxes.exec(this.id, {
      command: cmd,
      ...(opts?.cwd ? { cwd: opts.cwd } : {}),
      ...(opts?.timeoutMs
        ? { timeout_seconds: Math.max(1, Math.ceil(opts.timeoutMs / 1000)) }
        : {}),
    });
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exit_code,
    };
  }

  async readFile(remotePath: string, maxBytes = 200_000): Promise<string> {
    const bytes = await this.client.sandboxes.readFile(this.id, remotePath);
    const capped = bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
    return new TextDecoder().decode(capped);
  }

  async writeFile(remotePath: string, content: string): Promise<void> {
    await this.client.sandboxes.writeFile(this.id, remotePath, content);
  }

  async destroy(): Promise<void> {
    await this.client.sandboxes.destroy(this.id);
  }
}

export class SandcoveryProvider implements SandboxProvider {
  async create(opts: {
    networkDisabled: true;
    cpu?: number;
    memoryMb?: number;
    ttlMinutes: number;
  }): Promise<Sandbox> {
    if (!process.env.SANDCOVERY_API_KEY) {
      throw new Error(
        "SANDCOVERY_API_KEY is not set. Create a key at https://www.sandcovery.com/app and set it in .env (see .env.example).",
      );
    }
    const client = new Sandcovery();
    const cpu = opts.cpu ?? DEFAULT_CPU;
    const memoryMb = opts.memoryMb ?? DEFAULT_MEMORY_MB;
    const sandbox = await client.sandboxes.create({
      slug: slugFor(cpu, memoryMb),
      // Network off, spec §3.2. TTL 20 minutes by default (spec §3.2);
      // the API minimum is 60 s and the default is 1 h if unset.
      ttl_seconds: Math.max(60, opts.ttlMinutes * 60),
      egress: { mode: "deny_all" },
    });
    return new SandcoverySandbox(client, sandbox.id);
  }
}
