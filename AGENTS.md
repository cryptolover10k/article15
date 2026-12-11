<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project notes (Article 15, added Milestone 2 — not Next-generated)

- `next.config.ts` has `cacheComponents: true`. With it, route handlers
  must NOT use `export const runtime = "nodejs"` or
  `export const dynamic = "force-dynamic"` — the build rejects both.
  Route handlers are dynamic by default; just omit them.
- Dynamic pages that read `params` (e.g. `/check/[jobId]`,
  `/report/[jobId]`) must wrap the `use(params)` part in `<Suspense>`
  or the production build fails at prerendering.
- `params` in route handlers and pages is a Promise: `await params` /
  `use(params)` (Next 15+).
- `node --test tests/*.test.ts` runs the unit tests (built-in runner);
  `node --test tests/` does not glob. Test files import lib code with
  explicit `.ts` extensions and are excluded from tsconfig so
  `next build` type-checking stays green.
