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

/** True when the IPv4 address (as four octets) is public and routable.
 *  Blocks private, loopback, link-local, CGNAT shared space,
 *  benchmarking, documentation, multicast and reserved ranges. */
function isPublicIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0) return false; // 0.0.0.0/8 "this host" (incl. 0.0.0.0)
  if (a === 10) return false; // 10/8 private
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64/10 CGNAT
  if (a === 127) return false; // 127/8 loopback
  if (a === 169 && b === 254) return false; // 169.254/16 link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // 172.16/12 private
  if (a === 192 && b === 0 && c === 2) return false; // 192.0.2/24 TEST-NET-1
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0/24
  if (a === 192 && b === 168) return false; // 192.168/16 private
  if (a === 198 && (b === 18 || b === 19)) return false; // 198.18/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // 198.51.100/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // 203.0.113/24 TEST-NET-3
  if (a >= 224) return false; // multicast + reserved
  return true;
}

/** Parse an IPv6 address into its eight 16-bit groups, or null when it
 *  does not parse. Handles "::" compression and an embedded IPv4 tail
 *  ("::ffff:192.0.2.1"). Judging the parsed address — instead of
 *  matching string prefixes — catches every spelling of loopback and
 *  unique-local, e.g. the expanded "0:0:0:0:0:0:0:1" (finding F04). */
function parseIpv6(ip: string): number[] | null {
  let rest = ip.toLowerCase().split("%")[0]; // drop any zone id
  // Embedded IPv4 tail counts as two groups.
  const v4Tail = rest.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  let tailGroups: number[] = [];
  if (v4Tail) {
    const octets = v4Tail.slice(1).map(Number);
    if (octets.some((o) => o > 255)) return null;
    tailGroups = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]];
    rest = rest.slice(0, rest.length - v4Tail[0].length);
    if (rest.endsWith(":") && !rest.endsWith("::")) rest = rest.slice(0, -1);
    if (rest === "") rest = "::";
  }
  const halves = rest.split("::");
  if (halves.length > 2) return null;
  const parseHalf = (half: string): number[] | null => {
    if (half === "") return [];
    const groups: number[] = [];
    for (const part of half.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
      groups.push(parseInt(part, 16));
    }
    return groups;
  };
  const head = parseHalf(halves[0]);
  if (head === null) return null;
  let groups: number[];
  if (halves.length === 2) {
    const tail = parseHalf(halves[1]);
    if (tail === null) return null;
    const missing = 8 - tailGroups.length - head.length - tail.length;
    if (missing < 1) return null; // "::" must stand for at least one group
    groups = [...head, ...Array(missing).fill(0), ...tail, ...tailGroups];
  } else {
    groups = [...head, ...tailGroups];
  }
  return groups.length === 8 ? groups : null;
}

/** True when the IP is a public, routable address. Blocks private,
 *  loopback, link-local, CGNAT, documentation and multicast ranges. */
export function isPublicIp(ip: string): boolean {
  const version = isIP(ip.split("%")[0]);
  if (version === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return isPublicIpv4Octets(a, b, c);
  }
  if (version === 6) {
    const g = parseIpv6(ip);
    if (g === null) return false;
    const isAllZero = g.every((x) => x === 0);
    if (isAllZero) return false; // :: unspecified
    if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return false; // ::1 loopback, any spelling
    if ((g[0] & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
    if ((g[0] & 0xfe00) === 0xfc00) return false; // fc00::/7 unique-local
    if ((g[0] & 0xff00) === 0xff00) return false; // ff00::/8 multicast
    if (g[0] === 0x2001 && g[1] === 0x0db8) return false; // 2001:db8::/32 documentation
    // IPv4-mapped (::ffff:a.b.c.d, either spelling): judge the v4 part.
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
      return isPublicIpv4Octets(g[6] >> 8, g[6] & 0xff, g[7] >> 8);
    }
    // NAT64 well-known prefix (64:ff9b::/96) embeds an IPv4 address in
    // the last 32 bits: judge the embedded address.
    if (g[0] === 0x0064 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
      return isPublicIpv4Octets(g[6] >> 8, g[6] & 0xff, g[7] >> 8);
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
