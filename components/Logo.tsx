/**
 * Logo — option A, "Missing cell" (spec §10.1).
 * A 4x4 grid: 15 solid ink squares and the 16th (bottom-right) as an
 * orange outline. The orange outline never changes; the squares are ink
 * on light themes and off-white on dark themes.
 */

const CELLS: Array<[number, number]> = [];
for (const y of [2, 18, 34, 50]) {
  for (const x of [2, 18, 34, 50]) {
    // Skip the bottom-right cell: it is the orange outline, not a square.
    if (x === 50 && y === 50) continue;
    CELLS.push([x, y]);
  }
}

export type LogoTheme = "light" | "dark";

export function Logo({
  size = 64,
  theme = "light",
  className,
  decorative = false,
}: {
  size?: number;
  theme?: LogoTheme;
  className?: string;
  /** True when the logo is purely decorative next to a text label. */
  decorative?: boolean;
}) {
  const fill = theme === "dark" ? "#EDEBE5" : "#12161C";
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "Article 15 logo"}
      aria-hidden={decorative || undefined}
    >
      <g fill={fill}>
        {CELLS.map(([x, y]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="12" height="12" rx="2.5" />
        ))}
      </g>
      <rect
        x="51.25"
        y="51.25"
        width="9.5"
        height="9.5"
        rx="1.75"
        fill="none"
        stroke="#E4572E"
        strokeWidth="2.5"
      />
    </svg>
  );
}
