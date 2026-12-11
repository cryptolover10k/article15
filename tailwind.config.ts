import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Design tokens, spec §10.3. Values come from CSS variables in
        // app/globals.css so [data-theme="dark"] can switch them.
        bg: "var(--bg)",
        surface: "var(--surface)",
        "surface-2": "var(--surface-2)",
        panel: "var(--panel)",
        "panel-inner": "var(--panel-inner)",
        border: "var(--border)",
        divider: "var(--divider)",
        "border-strong": "var(--border-strong)",
        ink: "var(--ink)",
        "on-ink": "var(--on-ink)",
        "text-2": "var(--text-2)",
        muted: "var(--muted)",
        missing: "var(--missing)",
        "missing-text": "var(--missing-text)",
        "btn-hover": "var(--btn-hover)",
        // Sandbox log colours (same in both themes), spec §10.3.
        "log-text": "#C4C9D0",
        "log-value": "#F7F6F2",
        "log-verb": "#8B93A0",
        "log-warn": "#F2C94C",
        "log-live": "#7FD1A8",
      },
      fontFamily: {
        display: ["var(--font-display)", "sans-serif"],
        sans: ["var(--font-sans)", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
      borderRadius: {
        card: "16px",
        table: "14px",
        btn: "12px",
        input: "10px",
        square: "3px",
      },
      maxWidth: {
        content: "1200px",
      },
    },
  },
  plugins: [],
};

export default config;
