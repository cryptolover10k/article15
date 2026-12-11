import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // CSS is processed by PostCSS (tailwindcss v3 + autoprefixer, see
  // postcss.config.js). No Turbopack CSS loader rule: the scaffold's
  // @tailwindcss/turbopack rule belonged to Tailwind v4, which we removed.
  //
  // Vercel deploy: several files are read from disk at request time via
  // process.cwd() and are NOT statically imported, so Vercel's file
  // tracing would leave them out of the serverless function bundles:
  //   - seed/tunewave_export.zip — the sample export (POST /api/jobs
  //     with sample=true). Generated at build time by `npm run seed`
  //     (see the "vercel-build" script in package.json); the zip is
  //     gitignored, so without this the deployed sample button would
  //     always report "not generated yet".
  //   - seed/tunewave_privacy.html — the fictional Tunewave policy
  //     (GET /demo/tunewave-privacy, and the pipeline's Tunewave
  //     policy resolution). Committed, but still read from disk.
  //   - lib/parsers/*.py — the built-in parsers, uploaded into the
  //     sandbox by the pipeline (lib/pipeline/agent-steps.ts).
  // outputFileTracingIncludes (top-level in this Next version, per
  // node_modules/next/dist/docs/.../config/next-config-js/output.md)
  // forces those files into the matching route functions' bundles.
  // Only the zip is traced, never the 327 MB uncompressed export dir.
  outputFileTracingIncludes: {
    "/api/jobs": [
      "./seed/tunewave_export.zip",
      "./seed/tunewave_privacy.html",
      "./lib/parsers/*.py",
    ],
    "/demo/tunewave-privacy": ["./seed/tunewave_privacy.html"],
  },
};

export default nextConfig;
