// components/ChecksTable.tsx — "What the law says they must tell you"
// (spec §10.4, §10.5 screen 3). A real <table> with scoped headers,
// columns 30% / 16% / 54%, horizontal scroll under 720 px.

import type { Article15Check } from "@/lib/report";
import { StatusSquare, statusLabel } from "./StatusSquare";

export function ChecksTable({ checks }: { checks: Article15Check[] }) {
  return (
    <div className="overflow-x-auto rounded-table border border-border">
      <table className="w-full min-w-[640px] border-collapse bg-surface text-left">
        <colgroup>
          <col style={{ width: "30%" }} />
          <col style={{ width: "16%" }} />
          <col style={{ width: "54%" }} />
        </colgroup>
        <thead>
          <tr className="bg-surface-2 text-[13px] text-muted">
            <th scope="col" className="px-5 py-3 font-medium">
              What the law says
            </th>
            <th scope="col" className="px-5 py-3 font-medium">
              Status
            </th>
            <th scope="col" className="px-5 py-3 font-medium">
              Evidence
            </th>
          </tr>
        </thead>
        <tbody>
          {checks.map((check) => (
            <tr
              key={check.id}
              className="border-t border-divider align-top"
            >
              <th
                scope="row"
                className="px-5 py-4 text-[15px] font-medium text-ink"
              >
                {check.label}
                <span className="mt-1 block font-mono text-[12px] font-normal text-muted">
                  {check.basis}
                </span>
              </th>
              <td className="px-5 py-4">
                <span className="inline-flex items-center gap-2 text-sm">
                  <StatusSquare status={check.status} />
                  <span
                    className={
                      check.status === "found"
                        ? "text-ink"
                        : "font-semibold text-missing-text"
                    }
                  >
                    {statusLabel(check.status)}
                  </span>
                </span>
              </td>
              <td className="px-5 py-4 text-[15px] leading-relaxed text-text-2">
                {check.evidence}
                {check.files.length > 0 && (
                  <span className="mt-1 block font-mono text-[12px] text-muted">
                    {check.files.join(", ")}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
