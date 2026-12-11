# Article 15

![Article 15 logo](public/logo.svg)

**Did they send you all your data?**

> **Demo (planned, not live yet):** https://article15.govmind.xyz — the subdomain is confirmed but nothing is deployed there yet. Demo video: TODO (recorded in Milestone Sun 12:00–15:00).

## The problem

Under GDPR Article 15 (and similar laws such as the UK GDPR and California's CCPA), anyone can ask a company for a copy of the data it holds about them, plus *why* it uses it, *who* it shares it with, *how long* it keeps it and *where* it got it. Companies reply with a ZIP of unreadable JSON/CSV/HTML — and the reply is often incomplete. Nobody can tell just by looking at it.

## What Article 15 does

- Opens your export safely in a throwaway sandbox — no network, destroyed when the check ends.
- Explains what the company holds about you, in plain language with counts.
- Checks the reply against the law (the 8 Article 15 items) and against the company's own privacy policy.
- Drafts a follow-up request for everything missing, citing the exact clause — you send it yourself. Article 15 never contacts a company for you.

## Try it

- **On the site:** use the "Try it with a sample export" button — it runs the fictional Tunewave export (no account, no real data). It needs the seed generated first (`npm run seed`); the button reports that clearly if the seed is missing.
- **Locally:** see [Run locally](#run-locally) below.

## How it works

```
Browser (Next.js app)
  │  upload ZIP (multipart, streamed)          ▲ Server-Sent Events: progress + log lines
  ▼                                            │
API (Next.js route handlers, Node runtime) ────┘
  │
  ├─ Agent loop (LLM with tools)  ── tools ──►  Sandbox (Sandcovery; Docker fallback)
  │                                              - unzip, list, parse, run agent-written code
  │                                              - NO network access
  ├─ Policy fetcher (server-side, public http/https only)
  └─ Checks engine (deterministic rules)  ──►  Report JSON  ──►  Letter generator
```

The 5 visible steps:

1. **Unpack** — create sandbox, upload ZIP, safety-check, unzip, inventory.
2. **Sort** — classify files into data categories; the agent writes a parser for any unknown format.
3. **Read policy** — fetch the company's privacy policy and extract the data types it says it collects.
4. **Compare** — map each policy data type to evidence in the export, or mark it missing.
5. **Check Article 15 information** — look for the required information in the reply and the policy.

The deterministic checks (the LLM gathers evidence; rules in `lib/checks/` decide the status):

| Check | Legal basis | Found when |
|---|---|---|
| A copy of your data | Art. 15(3) | ≥ 1 machine-readable data file present |
| Why they use it | Art. 15(1)(a) | purposes stated in the reply or a file |
| What kinds of data they hold | Art. 15(1)(b) | categories of data listed |
| Who they share it with | Art. 15(1)(c) | named recipients, or specific categories of recipients |
| How long they keep it | Art. 15(1)(d) | a period, or the criteria used to set it |
| Where they got data you didn't give | Art. 15(1)(g) | source stated for data not provided by the user |
| Automated decisions or profiling | Art. 15(1)(h) | states whether Art. 22 decision-making/profiling is used |
| Your rights, including to complain | Art. 15(1)(e)–(f) | mentions rectify/erase/restrict/object and the right to complain |

## Why Sandcovery

The export is untrusted input — a ZIP from a company could contain anything. Article 15 never opens it on the API server. It runs in a Sandcovery sandbox with no network access and a 20-minute TTL, where the agent can unzip it, parse it, and even write and run its own Python parser for a format it has never seen (the demo moment: an unknown binary file turns into 214 recovered ad-interest labels). The sandbox is destroyed when the check ends, on cancel, or on timeout.

The sandbox is hidden behind `lib/sandbox/` (`types.ts` → `sandcovery.ts` / `docker.ts`, selected with `SANDBOX_PROVIDER`), so a local Docker fallback can be swapped in if the sponsor API misbehaves during the demo. The Sandcovery adapter uses the real TypeScript SDK (`@sandcovery/sdk` 0.43.0, docs at https://www.sandcovery.com/docs/quickstart): `sandboxes.create({ slug: "sandcovery/1x2:cheapest", ttl_seconds: 1200, egress: { mode: "deny_all" } })`, `sandboxes.exec`, `sandboxes.writeFile` / `readFile`, `sandboxes.destroy`. See `lib/sandbox/sandcovery.ts` for the verified method names and the TODO (it needs `SANDCOVERY_API_KEY`; up to 750 free vCPU-hours per team).

## Privacy

- Files exist **only inside the sandbox**, which is destroyed when the check ends, on cancel, or after 20 minutes.
- The server keeps only the **report JSON** in memory, for 30 minutes, then drops it.
- **Server logs never contain file contents**, record examples, names, emails or IPs from the export. Log step names and counts only.
- Examples shown in the report are **redacted** by default (e.g. `j•••@gmail.com`), with a "Show" toggle client-side.
- **LLM provider: OpenAI.** The agent runs on OpenAI (default model `gpt-4o`, overridable with `OPENAI_MODEL`). OpenAI only ever sees what the agent chooses to `peek` or `run_python` output, truncated — never your whole export, and never your raw files. No other model provider is involved.
- The deterministic checks read only the reply's cover letter (a few kilobytes) to look for the required Article 15 statements, and the policy text the fetcher retrieved. Neither is logged.
- The UI says, verbatim: "Opened in a throwaway sandbox", "Deleted when you close the report", "We never contact companies for you", "Not legal advice".

## Limitations

- **Not legal advice.** Article 15 flags what *looks* missing; it is not a lawyer.
- v1 platforms: Tunewave (seed), Spotify, Instagram/Meta, Google Takeout — anything else gets generic parsing.
- CCPA support is partial: the CCPA option runs the GDPR item set with CCPA wording on the labels.
- Checks depend on what the company sent: an item is "unclear" when the export gives no evidence either way.
- **Milestone 4 scope:** the follow-up letter (template in `lib/letter/template.ts`, `POST /api/jobs/:id/letter`, letter screen at `/report/[jobId]/letter` — neutral/firm tones, per-item checkboxes with renumbering, live re-render until the user edits the body by hand, copy / mailto: / download as .txt, reply-due card), dark theme verified in a real browser, mobile pass at 390 px (sticky draft bar, "Missing or unclear" list, header menu button), error states, and the accessibility pass (real elements, text labels on every status, 2 px orange focus, `aria-live` on steps and log, `prefers-reduced-motion`).
- **Sandbox proven on the VPS (2026-12-11, Docker 29.9.2):** the Docker fallback was run live on the VPS in throwaway `--network none` containers — `python3 -V` → Python 3.12.16, DNS/connect fails inside the container, and the seed `ads_targeting.dat` parsed in the container recovered exactly **214** ad-interest labels. The first attempt failed at `docker cp` because `python:3.12-slim` has no `/work` directory; `lib/sandbox/docker.ts` now `mkdir -p`s the destination's parent dir before copying. Deploy note: the adapter invokes plain `docker`, and on the VPS the `ubuntu` user needs sudo/docker-group access to the daemon socket — arrange that at deploy time.
- **Live agent run still not done:** no OpenAI key and no Sandcovery key exist in this environment, so the full pipeline (sandbox + live agent + real 16-row seed report + letter) has never run end to end. When no OpenAI key is set, the pipeline runs the deterministic path only (built-in parsers + a binary sniffer fallback for unknown files, logged as such) and says so in the report's notes — a live agent run is never faked.
- **Vercel deployment limits (see [docs/DEPLOY.md](docs/DEPLOY.md)).** The app is built for Vercel, but serverless changes three spec claims:
  - **Uploads are capped at 4 MB on the Vercel deployment, not 2 GB.** Vercel rejects any request body over 4.5 MB on every plan (413 `FUNCTION_PAYLOAD_TOO_LARGE`); the 20 MiB opt-in needs 4 GB Performance memory, which Hobby cannot select. The cap is `NEXT_PUBLIC_MAX_UPLOAD_MB` (default 2 GB locally / on a VPS), and the deployed form shows the real cap. The sample export is unaffected — it is generated at build time and read from disk server-side.
  - **A job lives in one function instance's memory.** The job store is an in-memory `Map` (spec §3.1). On Vercel, the POST that creates a job and the SSE request that follows it can land on different function instances, in which case the check reads as expired / not found. In practice the demo usually works — Fluid Compute keeps the instance warm and a single browser's requests tend to route to it — but it is not guaranteed. The durable fix after the hackathon is a shared store (e.g. Redis/KV); the spec's in-memory store is kept for v1.
  - **A full agent run can hit the 300 s function ceiling.** The agent loop's wall clock is 6 minutes, but Vercel Fluid Compute caps a single invocation at 300 s on Hobby (800 s on Pro). The routes declare `maxDuration = 300`; a job cut off this way is marked unclear for the untested items, per spec §10.6. The deterministic path (no agent) is far faster and is what the seed demo needs.
  - **Background work is not guaranteed after a response.** `POST /api/jobs` returns 201 immediately and the pipeline runs on — on a long-lived server that is fine; on Vercel the instance may be frozen once the response is sent. The SSE stream is what keeps the pipeline's instance alive while the check runs, so keep the Checking screen open.
- Uploads are spooled to a temp file on the API server and deleted once the file is inside the sandbox; Next's `formData()` parsing also holds the upload during parsing, so a future iteration could use a raw body parser for true zero-copy streaming. (`/tmp` on Vercel is writable, 512 MB ephemeral — the spooled upload fits easily under the 4.5 MB body cap.)

## Run locally

Prerequisites: Node.js 24+ and npm. Docker only if you want to run the Docker sandbox fallback (the default provider).

```sh
cp .env.example .env   # then fill in OPENAI_API_KEY etc.
npm install
npm run dev            # http://localhost:3000
```

Environment (see `.env.example`):

| Variable | Meaning |
|---|---|
| `OPENAI_API_KEY` | OpenAI key (same key as GovMind; it lives in GovMind's Render env and cannot be read back — supply it via secure entry or paste it into the host's env at deploy time) |
| `OPENAI_MODEL` | Model name, default `gpt-4o` (env-overridable to `gpt-4o-mini`) |
| `SANDBOX_PROVIDER` | `sandcovery` or `docker` (default when unset: `docker`) |
| `SANDCOVERY_API_KEY` | Sandcovery key from https://www.sandcovery.com/app (claim the 750 free vCPU-hours first) |
| `APP_BASE_URL` | Public base URL of the deployment, e.g. `https://article15.govmind.xyz` |

```sh
npm run build          # production build
npm run seed           # generate the Tunewave seed export (87 files, 327,155,712 bytes uncompressed, 28.9 MB zipped)
npm run seed -- --small  # tiny 10-file fixture in seed/fixture/ for fast local tests
npm test               # unit tests (zip safety, checks engine, policy, redaction — node:test, no dependencies)
```

Deploying to Vercel: see [docs/DEPLOY.md](docs/DEPLOY.md) — it covers the env vars, the custom domain, the seed-at-build-time step, and the Vercel limits above. Nothing is deployed yet; do not push to GitHub or create the Vercel project without Francis's go-ahead.

## Team, licence, hackathon

Built by team **GovMind** for **Agent Stack 48 — AI Agents & Tools Hackathon** (lablab.build), 11–13 Dec 2026. Tracks: **Specialized AI Agents** + **Human+Tech Week**. Sponsor prize targeted: **Best Use of Sandcovery Technology**.

MIT licence — see [LICENSE](LICENSE).
