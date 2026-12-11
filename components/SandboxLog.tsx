// components/SandboxLog.tsx — the live sandbox log (spec §10.4).
//
// Dark panel, IBM Plex Mono 12.5/1.75, aria-live polite. Auto-scrolls
// to the bottom on new lines unless the user has scrolled up (then it
// stays put). `agent_parser` events render as the inset block titled
// "Agent wrote a parser" (spec §10.4); they do not occur in
// Milestone 2, but the component already supports them.

"use client";

import { useEffect, useRef, useState } from "react";

export interface LogEntry {
  seq: number;
  kind: "log" | "step" | "agent_parser";
  verb?: string;
  target?: string;
  result?: string;
  script?: string;
}

export function SandboxLog({ entries }: { entries: LogEntry[] }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    // User scrolled up if the bottom is more than 40 px away.
    setStuck(el.scrollHeight - el.scrollTop - el.clientHeight > 40);
  }

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || stuck) return;
    el.scrollTop = el.scrollHeight;
  }, [entries, stuck]);

  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      aria-live="polite"
      className="panel-bordered h-[420px] overflow-y-auto rounded-card bg-panel p-5 font-mono text-[12.5px] leading-[1.75] text-log-text"
    >
      <p className="flex items-center gap-2 text-log-value">
        <span
          aria-hidden="true"
          className="inline-block h-2 w-2 rounded-full bg-log-live"
        />
        Sandbox log
        <span className="text-log-verb">· network off · throwaway</span>
      </p>
      {entries.length === 0 && (
        <p className="mt-4 text-log-verb">Waiting for the sandbox…</p>
      )}
      <ul className="mt-4 space-y-2">
        {entries.map((entry) =>
          entry.kind === "agent_parser" ? (
            <li
              key={entry.seq}
              className="rounded-table bg-panel-inner p-4"
            >
              <p className="font-medium text-log-value">
                Agent wrote a parser
              </p>
              <p className="mt-1">
                <span className="text-log-verb">{entry.script ?? ""}</span>
                {entry.result ? ` → ran in sandbox → ${entry.result}` : ""}
              </p>
            </li>
          ) : (
            <li key={entry.seq} className="break-words">
              {entry.verb && (
                <span className="text-log-verb">{entry.verb} </span>
              )}
              {entry.target && (
                <span className="text-log-value">{entry.target}</span>
              )}
              {entry.result && <span> — {entry.result}</span>}
            </li>
          ),
        )}
      </ul>
    </div>
  );
}
