// app/demo/tunewave-privacy/route.ts — serves the fictional Tunewave
// privacy policy (spec §8.1) so the policy fetcher works offline-safe
// during the demo. The policy is a committed source file in
// seed/tunewave_privacy.html; it is read from disk at request time.
//
// NOTE: this reads from process.cwd()/seed, which works with
// `next dev` and `next start` from the project directory. On Vercel
// the file is included in the function bundle via
// outputFileTracingIncludes in next.config.ts — see docs/DEPLOY.md.


import { readFile } from "node:fs/promises";
import { join } from "node:path";

export async function GET(): Promise<Response> {
  try {
    const html = await readFile(
      join(process.cwd(), "seed", "tunewave_privacy.html"),
      "utf8",
    );
    return new Response(html, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return new Response("The Tunewave sample policy is not available.", {
      status: 500,
    });
  }
}
