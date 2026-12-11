// lib/sandbox/index.ts — provider selection (spec §3.2).
//
// SANDBOX_PROVIDER=sandcovery|docker. Default is docker for now: there is
// no Sandcovery API key yet (see sandcovery.ts TODO), and Docker is the
// fallback that runs without one. Flip the default to sandcovery once the
// key exists and the adapter has been run live.

import { DockerProvider } from "./docker";
import { SandcoveryProvider } from "./sandcovery";
import type { Sandbox, SandboxProvider } from "./types";

export type { Sandbox, SandboxProvider } from "./types";
export { DockerProvider } from "./docker";
export { SandcoveryProvider } from "./sandcovery";

export function getSandboxProvider(): SandboxProvider {
  const provider = (process.env.SANDBOX_PROVIDER ?? "docker").toLowerCase();
  if (provider === "sandcovery") return new SandcoveryProvider();
  if (provider === "docker") return new DockerProvider();
  throw new Error(
    `Unknown SANDBOX_PROVIDER "${provider}". Use "sandcovery" or "docker".`,
  );
}

/** Convenience: create a sandbox with the configured provider.
 *  Callers must destroy() in a finally block (spec §3.2). */
export function createSandbox(opts: {
  networkDisabled: true;
  cpu?: number;
  memoryMb?: number;
  ttlMinutes: number;
}): Promise<Sandbox> {
  return getSandboxProvider().create(opts);
}
