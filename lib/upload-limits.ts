// lib/upload-limits.ts — the maximum export upload, in one place.
//
// Spec §6 says 2 GB, and that is the default. On Vercel a serverless
// function rejects any request body over 4.5 MB (413
// FUNCTION_PAYLOAD_TOO_LARGE, all plans — see docs/DEPLOY.md), so a
// Vercel deployment must set NEXT_PUBLIC_MAX_UPLOAD_MB=4 (4 MB leaves
// headroom for the multipart overhead under the 4.5 MB body cap).
// The sample export is unaffected: it is generated at build time and
// read from disk server-side, so no upload body is involved.
//
// One variable, read by both the client form (build-time inlined, as
// NEXT_PUBLIC_ vars are) and the server route, so the two caps and
// the copy shown to the user can never disagree.

export function maxUploadMegabytes(): number {
  const raw = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return 2048; // 2 GB, spec §6.
}

export function maxUploadBytes(): number {
  return maxUploadMegabytes() * 1024 * 1024;
}

/** Human label for the cap, e.g. "2 GB" or "4 MB". */
export function maxUploadLabel(): string {
  const mb = maxUploadMegabytes();
  if (mb >= 1024 && mb % 1024 === 0) return `${mb / 1024} GB`;
  return `${mb} MB`;
}
