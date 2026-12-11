// components/ScoreGrid.tsx — the report's summary graphic (spec §10.2).
//
// The logo grid filled in row by row: found solid squares first, then
// missing outlines, then unclear dashed outlines. If total != 16, the
// grid has ceil(sqrt(total)) columns. role="img" with an aria-label, so
// the score is readable without seeing the squares (spec §10.7).

import { StatusSquare, type Status } from "./StatusSquare";

export function ScoreGrid({
  found,
  missing,
  unclear,
  size = 136,
}: {
  found: number;
  missing: number;
  unclear: number;
  size?: number;
}) {
  const total = found + missing + unclear;
  const cols = Math.max(1, Math.ceil(Math.sqrt(total)));
  const gap = 4;
  const cell = Math.max(8, (size - gap * (cols - 1)) / cols);
  const cells: Status[] = [
    ...Array<Status>(found).fill("found"),
    ...Array<Status>(missing).fill("missing"),
    ...Array<Status>(unclear).fill("unclear"),
  ];
  return (
    <div
      role="img"
      aria-label={`${total} checks: ${found} found, ${missing} missing, ${unclear} unclear`}
      className="grid"
      style={{
        gridTemplateColumns: `repeat(${cols}, ${cell}px)`,
        gap,
        width: size,
      }}
    >
      {cells.map((status, i) => (
        <StatusSquare key={i} status={status} size={cell} />
      ))}
    </div>
  );
}
