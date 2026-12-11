// lib/sandbox/types.ts — spec §3.2, verbatim interface.
// Adapters (sandcovery.ts, docker.ts) implement this; the agent loop only
// ever talks to this interface, so the provider can be swapped without
// touching agent code (spec §16.5: if the Sandcovery SDK differs from
// §3.2's interface, adapt the adapter, not the interface).

export interface Sandbox {
  id: string;
  upload(localPath: string, remotePath: string): Promise<void>;
  exec(cmd: string, opts?: { timeoutMs?: number; cwd?: string }):
    Promise<{ stdout: string; stderr: string; exitCode: number }>;
  readFile(remotePath: string, maxBytes?: number): Promise<string>;
  writeFile(remotePath: string, content: string): Promise<void>;
  destroy(): Promise<void>;
}

export interface SandboxProvider {
  create(opts: {
    networkDisabled: true;
    cpu?: number;
    memoryMb?: number;
    ttlMinutes: number;
  }): Promise<Sandbox>;
}
