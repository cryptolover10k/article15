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
// The key lives outside the repo: in Vercel env vars for the deployed app
// (SANDCOVERY_API_KEY, set by Francis), and in Muse's Secure Vault as
// custom.sandcovery for live tests from here. Until it is set, this adapter
// throws a clear error on create() and the Docker fallback
// (lib/sandbox/docker.ts) is the default provider (see index.ts).
//
// LIVE FINDINGS (2026-12-11, verified with the stored key via raw REST
// because the TS SDK rejects the hsurr: surrogate — see
// ~/workspace/custom-connectors/custom.sandcovery/CONNECTOR.md):
//   - The free 1,500 vCPUh grant runs on Sandworm/EC2, which cannot enforce
//     deny_all (EC2 is allow_all only). A deny_all create needs a provider
//     key connected in the dashboard. Francis connected Daytona (EU region)
//     on 2026-12-11, and deny_all creates route there.
//   - Daytona offers only 2x4 and 4x8 sizes: a 1x2 slug answers 422 with
//     options ["sandcovery/2x4:cheapest", "sandcovery/4x8:cheapest"]. So
//     create() passes slugs [requested, 2x4] and lets routing fall back.
//   - Daytona sandboxes run as user daytona with working dir /home/daytona;
//     /work does not exist and cannot be created (permission denied). The
//     adapter therefore maps the pipeline's /work/... paths to
//     <pwd>/work/... (see translatePath) and creates that dir at startup.
//     The pipeline and the agent prompt keep saying /work/...; only the
//     adapter knows the real path.
//   - LIVE BUG 2026-12-11 22:07 WAT, first real job on Vercel: the path
//     mapping covered the shell command and the file destination, but NOT
//     /work/... literals INSIDE uploaded scripts. inventory.py opens
//     "/work/inventory.json" and died at step 1 (no /work on Daytona).
//     writeFile() now translates the text content too (same replacement
//     as translateCommand). upload() still never rewrites bytes — the
//     export zip goes through it. The agent's run_python code goes through
//     writeFile, so its own parser gets the same fix.
//   - deny_all on Daytona, proven live: DNS fails, curl fails (CONNECT
//     tunnel 403), raw TCP connect() succeeds but transfers zero bytes
//     (HTTP recv b'', TLS handshake EOF). No traffic leaves the sandbox.
//     Sniffer run inside it recovered exactly 214 labels.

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
  /** Provider working dir (e.g. /home/daytona); /work/... maps under it. */
  private readonly home: string;

  constructor(client: Sandcovery, id: string, home: string) {
    this.client = client;
    this.id = id;
    this.home = home;
  }

  /**
   * The pipeline (and the agent prompt) address the work dir as /work/...
   * (spec §3.2, and the Docker fallback really has /work). On Sandcovery
   * providers /work does not exist and cannot be created, so map it under
   * the provider working dir: /work/x -> <home>/work/x.
   */
  private translatePath(remotePath: string): string {
    if (remotePath === "/work") return `${this.home}/work`;
    if (remotePath.startsWith("/work/")) {
      return `${this.home}/work${remotePath.slice(5)}`;
    }
    return remotePath;
  }

  /**
   * Same mapping inside shell commands and script text (all /work there
   * are work paths). The lookahead catches the bare "/work" too — agent
   * code often builds paths with os.path.join("/work", ...) or
   * Path("/work"), where there is no trailing slash to split on — while
   * leaving lookalikes like /workshop or /work-foo untouched.
   */
  private translateCommand(cmd: string): string {
    return cmd.replace(/\/work(?![A-Za-z0-9_.-])/g, () => `${this.home}/work`);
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
    await this.client.sandboxes.writeFile(
      this.id,
      this.translatePath(remotePath),
      bytes,
    );
  }

  async exec(
    cmd: string,
    opts?: { timeoutMs?: number; cwd?: string },
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const result = await this.client.sandboxes.exec(this.id, {
      command: this.translateCommand(cmd),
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
    const bytes = await this.client.sandboxes.readFile(
      this.id,
      this.translatePath(remotePath),
    );
    const capped = bytes.length > maxBytes ? bytes.subarray(0, maxBytes) : bytes;
    return new TextDecoder().decode(capped);
  }

  async writeFile(remotePath: string, content: string): Promise<void> {
    // Text files only (scripts). The content can name /work/... paths
    // itself — e.g. inventory.py opens "/work/inventory.json" — and those
    // literals are NOT translated by translateCommand (it only sees the
    // shell command). So translate them here, the same way. upload()
    // takes raw bytes (the export zip) and must never be rewritten.
    await this.client.sandboxes.writeFile(
      this.id,
      this.translatePath(remotePath),
      this.translateCommand(content),
    );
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
    const requested = slugFor(cpu, memoryMb);
    // Not every provider runs every size (Daytona runs only 2x4 and 4x8:
    // a 1x2 slug answers 422). Pass the requested size first with 2x4 as
    // the fallback; routing tries them in order.
    const slugs = [requested, "sandcovery/2x4:cheapest"].filter(
      (s, i, all) => all.indexOf(s) === i,
    );
    const sandbox = await client.sandboxes.create({
      slugs,
      // Network off, spec §3.2. TTL 20 minutes by default (spec §3.2);
      // the API minimum is 60 s and the default is 1 h if unset.
      ttl_seconds: Math.max(60, opts.ttlMinutes * 60),
      egress: { mode: "deny_all" },
    });
    // Learn the provider working dir (exec starts there) and make the
    // mapped work dir: the pipeline addresses /work/..., which the
    // adapter translates to <home>/work/... (see translatePath).
    const pwd = await client.sandboxes.exec(sandbox.id, { command: "pwd" });
    const home = pwd.stdout.trim();
    if (!home || !home.startsWith("/")) {
      await client.sandboxes.destroy(sandbox.id);
      throw new Error(
        `Sandcovery sandbox ${sandbox.id} answered an unusable working dir: ${JSON.stringify(pwd.stdout)}`,
      );
    }
    await client.sandboxes.exec(sandbox.id, {
      command: `mkdir -p ${home}/work`,
    });
    return new SandcoverySandbox(client, sandbox.id, home);
  }
}
