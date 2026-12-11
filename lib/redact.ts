// lib/redact.ts — example redaction (spec §7).
//
// Examples in the report are redacted by default, with a client-side
// "Show" toggle. Client-safe: no Node imports, so components can use it
// directly. The rule follows the spec: an email shows its first
// character, "•••", then "@domain" (e.g. j•••@gmail.com); anything else
// shows its first 2 and last 2 characters.

export function redactExample(value: string): string {
  const v = value.trim();
  if (!v) return v;
  const at = v.indexOf("@");
  if (at > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
    return `${v[0]}•••${v.slice(at)}`;
  }
  if (v.length <= 4) return `${v[0]}•••`;
  return `${v.slice(0, 2)}•••${v.slice(-2)}`;
}
