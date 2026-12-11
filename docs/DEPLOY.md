# Deploying Article 15 on Vercel

> **Status: prep only.** Nothing is deployed yet. No GitHub repo exists,
> no Vercel project exists, and neither API key exists (see
> [What is still missing](#what-is-still-missing)). This document is the
> exact checklist for the deploy step (spec §12, Sun 08:00–12:00) — do
> not run it without Francis's go-ahead (spec §16.6: ask before
> deploying or pushing to GitHub).

## 1. Prerequisites

- **Public GitHub repo** with this code pushed (MIT licence, no secrets
  — run `git log -p | grep -i key` before pushing, spec §15).
- **OpenAI key** — the same key as GovMind. It lives in GovMind's
  Render env and cannot be read back out of Render; supply it via
  secure entry or paste it into Vercel's env vars at deploy time.
- **Sandcovery key** — claim the 750 free vCPU-hours first, then create
  a key (keys start `ak_`) at https://www.sandcovery.com/app.
- **Vercel account** linked to Francis's GitHub (`cryptolover10k`).
  `govmind.xyz` DNS is Vercel-managed, so the subdomain below
  configures itself once added in the dashboard.

## 2. Create the Vercel project

1. Vercel dashboard → **Add New → Project** → **Import** the GitHub
   repo (`cryptolover10k/article15`).
2. **Framework Preset:** Next.js (auto-detected).
3. **Root Directory:** the repo root (`.`).
4. **Build & Development Settings** (defaults are correct, verify):
   - Install Command: `npm install`
   - Build Command: `npm run vercel-build` — Vercel runs the
     `vercel-build` script when it exists. Ours runs `npm run seed`
     first (~11 s, deterministic) so the Tunewave sample export exists
     at build time, then `next build`. Without this the deployed
     "Try it with a sample export" button would report "not generated
     yet": the seed zip is gitignored and cannot exist in the repo.
   - Output Directory: default (`.next`).
5. **Node.js Version:** 24.x (dashboard → Settings → General). The
   repo also ships an `.nvmrc` with `24`. Required: `@sandcovery/sdk`
   needs Node ≥ 24.14.
6. **Functions:** leave Fluid Compute on (the default for new
   projects — do not disable it). The routes declare
   `maxDuration = 300` in code; 300 s is the Hobby ceiling and the
   Pro default (see §5).

## 3. Environment variables

Set all of these in the dashboard (**Settings → Environment
Variables**), Production scope. Never commit them.

| Variable | Value | Notes |
|---|---|---|
| `OPENAI_API_KEY` | *(the GovMind key)* | Required. Without it the pipeline runs the deterministic path only and says so in the report — a live agent run is never faked. |
| `OPENAI_MODEL` | `gpt-4o` | Default is already `gpt-4o`; set explicitly so the deploy is self-documenting. `gpt-4o-mini` also works. |
| `SANDBOX_PROVIDER` | `sandcovery` | **Required on Vercel.** The code default is `docker`, and there is no Docker on Vercel — an unset value makes every job fail with `spawn docker ENOENT`. |
| `SANDCOVERY_API_KEY` | *(key from sandcovery.com/app)* | Required. Without it the Sandcovery adapter throws a clear error: "SANDCOVERY_API_KEY is not set. Create a key at https://www.sandcovery.com/app …" |
| `APP_BASE_URL` | `https://article15.govmind.xyz` | Used for the policy URL shown in the Tunewave report. |
| `NEXT_PUBLIC_MAX_UPLOAD_MB` | `4` | **Required on Vercel** — see §5. Without it the form advertises the 2 GB spec limit and uploads over 4.5 MB fail with a platform 413. |

## 4. Custom domain

1. Dashboard → **Settings → Domains** → add `article15.govmind.xyz`.
2. `govmind.xyz` is Vercel-managed, so the DNS record is created
   automatically; wait for the certificate ("Valid Configuration").
3. Set it as the production domain. The preview deployment URL stays
   available for testing before the domain is attached.

## 5. Vercel limits that change the spec — read before demoing

These are platform facts (checked against Vercel's docs, Dec 2026),
not app bugs. The README's Limitations section says the same thing in
short form.

- **Uploads: 4.5 MB request-body cap, every plan.** Vercel rejects
  any request body over 4.5 MB with `413 FUNCTION_PAYLOAD_TOO_LARGE`
  before our code runs. A 20 MiB opt-in exists in public beta
  (`VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`) but requires the 4 GB
  Performance memory setting, which Hobby cannot select (fixed 2 GB).
  Consequence: on the Vercel deployment, real exports must be ≤ 4 MB
  — the spec's "up to 2 GB" does not hold there. The form and the API
  both enforce `NEXT_PUBLIC_MAX_UPLOAD_MB` (= 4 on Vercel) so the user
  gets our error, not a bare 413. The **sample export is unaffected**:
  it is generated at build time and read from disk server-side, so no
  upload body is involved. A real fix (direct-to-storage upload via
  Vercel Blob / S3, then pass a URL to the function) is out of scope
  for v1.
- **Duration: 300 s per invocation (Fluid Compute).** Hobby: 300 s
  default and maximum. Pro: 300 s default, 800 s maximum. The clock
  includes streamed responses, so the SSE stream is also bounded.
  The agent loop's wall clock is 6 minutes (360 s) — a full agent run
  can be cut off on Hobby. The routes declare `maxDuration = 300`;
  on Pro, raise that number (up to 800) rather than the loop limit.
  The deterministic path (no agent) is far faster and is what the
  seed demo needs.
- **Jobs live in one function instance's memory.** The job store is an
  in-memory `Map` (spec §3.1). On Vercel, the POST that creates a job
  and the SSE request that follows it can land on different function
  instances, in which case the check reads as expired / not found
  ("We couldn't find this check… Run the check again."). In practice
  the demo usually works — Fluid Compute keeps the instance warm and
  one browser's requests tend to route to it — but it is not
  guaranteed. The durable fix after the hackathon is a shared store
  (e.g. Redis / Vercel KV); the in-memory store is kept for v1.
- **Background work is not guaranteed after a response.**
  `POST /api/jobs` returns 201 immediately and the pipeline runs on.
  On a long-lived server that is fine; on Vercel the instance may be
  frozen once the response is sent. The SSE stream is what keeps the
  pipeline's instance alive while the check runs — keep the Checking
  screen open for the whole check.
- **Function bundle: 250 MB uncompressed (standard).** We are well
  under it. The 28.9 MB seed zip is traced into the `/api/jobs`
  function only (via `outputFileTracingIncludes` in `next.config.ts`);
  the 327 MB uncompressed export directory is never traced.
- **`/tmp` is writable (512 MB ephemeral).** Uploads are spooled
  there and deleted once inside the sandbox — fine under the 4.5 MB
  body cap.
- **No Docker fallback on Vercel.** If the Sandcovery API is down
  during the demo there is no fallback on this host; the Docker
  fallback is local / VPS only (it was proven on the VPS, README
  Limitations). If Sandcovery is unavailable, the job errors clearly
  instead of silently degrading.

## 6. Post-deploy verification checklist

Run these in a fresh browser (logged out), in order:

1. `https://article15.govmind.xyz/` loads — H1 "Did they send you
   all your data?", drop zone says "A .zip up to 4 MB".
2. `/demo/tunewave-privacy` returns 200 and the 14-section Tunewave
   policy (this proves the traced file made it into the bundle).
3. **"Try it with a sample export"** — the Checking screen streams
   steps 1–5, the log shows the sandbox unpacking 87 files, and the
   agent-parser block appears for `ads_targeting.dat`.
4. **Report shows 9 of 16 checks passed** ("Tunewave's reply looks
   incomplete"), with the 4×4 grid, the checks table, the 3 missing
   policy cards (location, device IDs, voice recordings), and the
   holdings (14,220 plays · 1,032 searches · 214 ad-interest labels
   · 61 traits · 38 playlists · 24 receipts).
5. **"Draft follow-up request"** opens the letter with the spec's
   5 numbered items; Copy works; tone switch re-renders.
6. Upload a real export ≤ 4 MB (your own Spotify/Instagram export)
   and confirm the same flow works — blur personal data in any
   screenshot or video.
7. Check the Vercel function logs for the deployment: no export
   contents, names, emails or IPs in the logs (spec §7).

## 7. What is still missing

- **Both keys** (`OPENAI_API_KEY`, `SANDCOVERY_API_KEY`) — no live
  verification of the deployed app is possible until they exist.
- **GitHub repo** — nothing pushed yet; the Vercel project cannot be
  created until the repo exists.
- **Vercel project / domain** — not created; nothing is deployed.

## 8. Rollback

Vercel keeps every deployment. If a deploy misbehaves, promote the
previous deployment from the dashboard (Deployments → ⋯ → Promote
to Production) — no code change needed. To take the demo down, remove
the custom domain (Settings → Domains) or delete the project.

## 9. Known issues (pre-existing, non-blocking)

- `npm run lint` reports 2 errors in `app/report/[jobId]/letter/page.tsx`
  (`react-hooks/set-state-in-effect`: the letter page syncs state
  inside effects). They pre-date this deploy prep and do **not** fail
  `next build` — the production build does not run ESLint in this
  project — so they do not block a Vercel deploy. Fix by deriving the
  letter state during render (React's render-phase adjustment pattern)
  in a follow-up, not during the deploy window.
