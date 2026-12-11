// lib/policy/fetch.ts — server-side privacy-policy fetch (spec §3.3).
//
// https/http only, public hosts only (private/loopback ranges are
// blocked after DNS resolution), 5 MB cap, 10 s timeout, at most
// 3 redirects. Scripts and styles are stripped; text and headings are
// kept. The fetch never runs inside the sandbox — the policy is public
// web content, fetched by the API server.

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface FetchedPolicy {
  url: string;
  finalUrl: string;
  status: number;
  html: string;
  text: string;
  headings: { level: number; text: string }[];
}

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB, spec §3.3.
const TIMEOUT_MS = 10_000; // 10 s, spec §3.3.
const MAX_REDIRECTS = 3;

/** True when the IP is a public, routable address. Blocks private,
 *  loopback, link-local, CGNAT, documentation and multicast ranges. */
export function isPublicIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === 10) return false; // 10/8
    if (a === 127) return false; // 127/8 loopback
    if (a === 169 && b === 254) return false; // 169.254/16 link-local
    if (a === 172 && b >= 16 && b <= 31) return false; // 172.16/12
    if (a === 192 && b === 0 && c === 2) return false; // 192.0.2/24 TEST-NET-1
    if (a === 192 && b === 0 && c === 0) return false; // 192.0.0/24
    if (a === 192 && b === 168) return false; // 192.168/16
    if (a === 198 && (b === 18 || b === 19)) return false; // 198.18/15 CGNAT
    if (a === 198 && b === 51 && c === 100) return false; // 198.51.100/24 TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return false; // 203.0.113/24 TEST-NET-3
    if (a >= 224) return false; // multicast + reserved
    return true;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return false;
    if (
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb")
    ) {
      return false; // fe80::/10 link-local
    }
    if (lower.startsWith("fc") || lower.startsWith("fd")) {
      return false; // fc00::/7 unique-local
    }
    if (lower.startsWith("2001:db8")) return false; // documentation
    if (lower.startsWith("::ffff:")) {
      // IPv4-mapped: judge the v4 part.
      return isPublicIp(lower.slice("::ffff:".length));
    }
    return true;
  }
  return false;
}

async function assertPublicHost(hostname: string): Promise<void> {
  if (hostname === "localhost" || hostname.endsWith(".local")) {
    throw new Error(
      `The policy host ${hostname} is not a public address.`,
    );
  }
  let addresses: { address: string }[];
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve ${hostname}.`);
  }
  for (const a of addresses) {
    if (!isPublicIp(a.address)) {
      throw new Error(
        `The policy host ${hostname} does not resolve to a public address.`,
      );
    }
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

/** Strip scripts/styles, then tags, keeping readable text. */
export function htmlToText(html: string): string {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
  const withBreaks = withoutScripts.replace(
    /<\/(p|div|section|article|li|h[1-6]|tr|blockquote)>/gi,
    "\n",
  );
  const stripped = withBreaks.replace(/<[^>]+>/g, " ");
  return decodeEntities(stripped)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

export function extractHeadings(
  html: string,
): { level: number; text: string }[] {
  const headings: { level: number; text: string }[] = [];
  const re = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (text) headings.push({ level: Number(m[1]), text });
  }
  return headings;
}

export async function fetchPolicy(url: string): Promise<FetchedPolicy> {
  let current = url;
  let res: Response | undefined;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const parsed = new URL(current);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(
        "The privacy policy link must start with http:// or https://.",
      );
    }
    await assertPublicHost(parsed.hostname);
    res = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "user-agent": "Article15/0.1 (privacy-policy fetch)",
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new Error("The policy link redirected without a destination.");
      }
      if (i === MAX_REDIRECTS) {
        throw new Error("The policy link redirected too many times.");
      }
      current = new URL(location, current).toString();
      continue;
    }
    break;
  }
  if (!res) throw new Error("Could not fetch the policy.");
  if (!res.ok) {
    throw new Error(`The policy page returned HTTP ${res.status}.`);
  }
  const contentType = res.headers.get("content-type") ?? "";
  if (
    contentType &&
    !/text\/html|application\/xhtml/i.test(contentType)
  ) {
    throw new Error("The policy link did not return an HTML page.");
  }
  // 5 MB cap: stream the body and stop over the cap (spec §3.3).
  const reader = res.body?.getReader();
  if (!reader) throw new Error("Could not read the policy page.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      if (total > MAX_BYTES) {
        try {
          await reader.cancel();
        } catch {
          // Already closed.
        }
        throw new Error("The policy page is larger than 5 MB.");
      }
      chunks.push(value);
    }
  }
  const html = new TextDecoder().decode(Buffer.concat(chunks));
  return {
    url,
    finalUrl: current,
    status: res.status,
    html,
    text: htmlToText(html),
    headings: extractHeadings(html),
  };
}
