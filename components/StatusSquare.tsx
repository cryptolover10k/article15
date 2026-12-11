// components/StatusSquare.tsx — the status language (spec §10.2).
//
// Found = solid ink square. Missing = orange outline square (2 px).
// Unclear = orange dashed outline square. Pending = grey outline
// square. Orange means missing, and nothing else. Every status also
// has a text label next to it in the UI — colour is never the only
// signal (spec §10.7).

export type Status = "found" | "missing" | "unclear" | "pending";

export function StatusSquare({
  status,
  size = 12,
}: {
  status: Status;
  size?: number;
}) {
  const style = { width: size, height: size, borderRadius: 3 };
  if (status === "found") {
    return (
      <span
        aria-hidden="true"
        className="inline-block shrink-0 bg-ink"
        style={style}
      />
    );
  }
  if (status === "missing") {
    return (
      <span
        aria-hidden="true"
        className="inline-block shrink-0 border-2 border-missing bg-transparent"
        style={style}
      />
    );
  }
  if (status === "unclear") {
    return (
      <span
        aria-hidden="true"
        className="inline-block shrink-0 border-2 border-dashed border-missing bg-transparent"
        style={style}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 border-2 border-border-strong bg-transparent"
      style={style}
    />
  );
}

export function statusLabel(status: Status): string {
  if (status === "found") return "Found";
  if (status === "missing") return "Missing";
  if (status === "unclear") return "Unclear";
  return "Pending";
}
