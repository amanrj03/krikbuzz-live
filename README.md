# Krikbuzz Live

A real-time, mobile-first AI cricket match centre engineered for sub-second score delivery, zero-gap WebSocket reconnect replay, live over predictions, moderated fan chat, and grounded AI commentary & Q&A.

---

## Live Deployment & Verified Benchmarks

- **Frontend (Render Web Service):** https://krikbuzz-web-ato6.onrender.com
- **Backend API & WS (Render Web Service):** https://krikbuzz-api-w8u2.onrender.com
- **Health Check:** https://krikbuzz-api-w8u2.onrender.com/api/health → `{ "status": "ok" }`
- **Verified 50-Client WS Benchmarks:**
  - **Local (via Nginx across `api-1` & `api-2`):** `50` concurrent clients | `15` reconnected | **`avg 3ms` | `p50 3ms` | `p95 5ms` | `max 5ms`** (SLA `< 1000ms`) | **`0` order / `0` duplicate / `0` gap errors**
  - **Live Render (`wss://krikbuzz-api-w8u2.onrender.com/ws`):** `50` concurrent clients | `15` reconnected | **`0` order / `0` duplicate / `0` gap errors** | inter-client spread `~455ms` *(raw `receiveTs - serverTs` includes client/server clock skew)*

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full system diagram, data model, trade-offs, and 100,000-fan scaling analysis.

---

## Test Logins

| Role | Email | Password | Notes |
|---|---|---|---|
| **Admin** *(auto-seeded demo account)* | `admin@krikbuzz.live` | `Admin@Krikbuzz2026!` | Demo-only evaluator login (override via `ADMIN_PASSWORD` in `.env`). Unlocks `POST /api/matches/:id/simulate` and the Admin Match Controls strip. |
| **Fan** | Sign up via UI or `POST /api/auth/signup` | User-chosen (`>= 6` chars) | Server always enforces `role: "fan"` (ignores client role input). |

---

## Feature Status Matrix

| ID | Feature | Status | Details |
|---|---|---|---|
| **M1** | Auth & Server-Enforced Roles | Done | bcrypt + JWT Bearer auth; `fan` / `admin` enforced server-side |
| **M2** | Live Feed & Exact Scorecard | Done | Atomic monotonic `seq`, legal-ball overs, CRR/RRR, full 2-team Scorecard (strict first-appearance batting order, maidens `M`, extras `b/lb/w/nb`, FoW, partnerships, `Yet to bat`, `PLAYING XI`) |
| **M3** | Sub-1s Realtime & Reconnect Replay | Done | Native `ws` + Redis Pub/Sub; `CATCHING_UP → DRAINING → LIVE` buffer |
| **M4** | Over Predictions & Leaderboard | Done | Strictly 1-based overs, locked on first ball (`409`), DB `UNIQUE` constraint, exact `10` / adjacent `3` / else `0`, live leaderboard broadcast |
| **M5** | Fan Chat (Rate Limit + Moderation) | Done | Realtime WS chat, Redis sliding-window `5 msgs / 10s` (`429`), pre-persistence moderation (`422`) |
| **M6** | Grounded, Non-Blocking AI | Done | Async single-ball commentary, Postgres `MatchFactSheet` Q&A with strict refusal guardrails |
| **M7** | Responsive Broadcast UI & A11y | Done | Broadcast Light theme (`#006B54` / `#FFFFFF`), sticky nav (desktop: `Live`/`Scorecard` + right rail; mobile: 4 tabs w/ resize guard), ARIA tabs, `Escape` dialog closing, `tabular-nums` |
| **G1** | 2-Instance WS Scale-Out | Done | `api-1` + `api-2` + Nginx dynamic DNS (`127.0.0.11`) + Redis leader-locked `demo` simulator |
| **G2** | AI Innings Summary | Done | 3 grounded highlights emitted automatically when an innings finishes |
| **Bonus 1** | Wicket Push Notifications | Done | Browser Notification API with bell toggle & mute persistence (skipped on replayed catch-ups) |
| **Bonus 2** | Offline PWA Scorecard | Done | `manifest.json`, `/sw.js`, IndexedDB full-cycle scorecard & ball cache, auto-sync via `?since=<seq>` |
| **Bonus 3** | Voice "Ask the Match" | Done | Web Speech API mic input + optional speech synthesis read-aloud |
| **Extra** | Worm Graph & Manhattan Toggle | Done | Ball-by-ball SVG cumulative comparison chart (circle/square wicket halos, pulsing live tip, tooltips) + 2nd-innings Win Predictor |
| **Extra** | Crowd Pulse & System Inspector | Done | Micro-batched WS emoji reactions (`🔥👏😱🏏`) + tucked-away `"Under the Hood"` drawer (`Simulate 5s Network Drop`, telemetry, AI grounding proof) |

---

## Local & Docker Setup

### Option A: One-Command Full Stack (Recommended)

```bash
cp .env.example .env
# Optional: set GEMINI_API_KEY and/or GROQ_API_KEY in .env
docker compose up --build -d
```

- **Web App:** `http://localhost:3000`
- **API / WS (Nginx LB across `api-1` & `api-2`):** `http://localhost:4000` / `ws://localhost:4000/ws?matchId=demo`
- **Docker Host Ports:** Postgres `5434` (`POSTGRES_HOST_PORT`), Redis `6380` (`REDIS_HOST_PORT`) — avoids colliding with default host `5432`/`6379` services.

### Option B: Local Dev (Postgres & Redis in Docker)

```bash
docker compose up -d postgres redis
cp .env.example .env
pnpm install
pnpm --filter @krikbuzz/shared build
pnpm db:generate
pnpm db:push
pnpm db:seed
# Terminal 1:
pnpm dev:api
# Terminal 2:
pnpm dev:web
```

### Environment Variables (`.env.example`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API & WebSocket server port |
| `NODE_ENV` | `development` | Enforces strong `JWT_SECRET` when `production` |
| `CORS_ORIGIN` | `*` | Comma-separated allowed origins (set explicit web URL in prod) |
| `DATABASE_URL` | `postgresql://...@localhost:5432/krikbuzz` | PostgreSQL connection string (`5434` on host w/ Docker) |
| `REDIS_URL` | `redis://localhost:6379` | Redis URL (`rediss://` TLS supported; `6380` on host w/ Docker) |
| `JWT_SECRET` | _(dev only)_ | Required (`>= 16` chars, non-default) when `NODE_ENV=production` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `admin@krikbuzz.live` / see `.env.example` | Auto-seeded admin user on boot |
| `SIMULATOR_ENABLED` | `true` | Auto-starts `demo` match simulator |
| `DEMO_OVERS_PER_INNINGS` | `5` | Overs per innings for the looping `demo` match |
| `SIMULATOR_INTERVAL_MS` | `2500` | Cadence between deliveries (`<= 2900ms`) |
| `AI_PROVIDER` | `auto` | `auto` \| `groq` \| `gemini` \| `fallback` |
| `GROQ_API_KEY` / `GROQ_MODEL` | `openai/gpt-oss-20b` | Primary fast LLM when configured |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | `gemini-3.8-flash` | Secondary/alternative LLM when configured |
| `AI_TIMEOUT_MS` | `6000` | Upstream LLM timeout before failover/fallback |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Build-time API URL baked into Next.js client bundle |
| `NEXT_PUBLIC_WS_URL` | _(derived from API URL)_ | Optional explicit `ws://` or `wss://` endpoint |

---

## Required API & WebSocket Contract

| Method / Channel | Path | Request / Query | Response / Behavior |
|---|---|---|---|
| `GET` | `/api/health` | — | `200` `{ "status": "ok", "instanceId": "...", "aiProvider": "..." }` |
| `POST` | `/api/auth/signup` | `{ email, password, name }` | `201` `{ token, user }` (server forces `role: "fan"`) |
| `POST` | `/api/auth/login` | `{ email, password }` | `200` `{ token, user }` (`401` on bad credentials) |
| `GET` | `/api/matches` | — | `200` `{ matches: [...] }` (includes `id: "demo"`) |
| `GET` | `/api/matches/:id` | — | `200` `{ match, scorecard }` (includes `inningsScorecards` for both teams) |
| `GET` | `/api/matches/:id/balls` | `?since=<seq>` (optional `&cycle=<N>`) | `200` `{ balls: [...] }` strictly `seq > since`, ascending |
| `WS` | `/ws` | `?matchId=<id>&since=<seq>` (`matchld` accepted defensively) | Ball messages: `{ "type": "ball", "seq": <int>, ... }` |
| `POST` | `/api/matches/:id/predictions` | Auth; `{ innings, over, bucket }` (`0-5`\|`6-10`\|`11+`) | `201` created; `400` bad bucket; `409` locked or duplicate |
| `GET` | `/api/matches/:id/leaderboard` | — | `200` ranked standings (`10` exact / `3` adjacent / `0`) |
| `POST` | `/api/matches/:id/chat` | Auth; `{ text }` | `201` broadcast; `429` (>5 msgs/10s); `422` abusive content |
| `POST` | `/api/matches/:id/ask` | `{ question }` | `200` `{ answer, answerable, sources, provider }` |
| `POST` | `/api/matches/:id/simulate` | Admin Auth; `{ action? }` | `200` admin; `403` fan; `401` unauthenticated |

---

## Testing & Verification

```bash
# Shared & API unit tests (cricket math, batting order, maidens, AI guardrails)
pnpm --filter @krikbuzz/shared test
pnpm --filter @krikbuzz/api test

# Full Postgres-backed REST contract test suite
RUN_CONTRACT_TESTS=true pnpm --filter @krikbuzz/api test

# 50-client WebSocket load (<1s SLA) & mid-match reconnect replay test
WS_URL=ws://localhost:4000/ws API_URL=http://localhost:4000 pnpm test:ws
```

---

## AI Usage Log

### Development AI Usage
AI coding assistance (Antigravity) was used to accelerate scaffolding, boilerplate generation, UI iteration, and automated test authoring. All architecture decisions, API/WS contracts, database constraints, security guards, Dockerfiles, and live verification suites were reviewed, probed against live containers, and verified end-to-end.

### Runtime AI Usage
- **Providers:** Auto-detects **Groq** (`openai/gpt-oss-20b`) and **Gemini** (`gemini-3.8-flash`) with secondary failover and deterministic fallbacks.
- **Quota & Latency Safeguards:** Routine dot/1/2/extra commentary uses deterministic templates while live LLM calls are reserved for **high-leverage events** (wickets, `4`s, `6`s, end-of-over, innings summaries, chat moderation, and "Ask the Match"). Any `429` or `503` response triggers a `60s` per-provider cooldown backoff.
- **Hallucination Prevention:** "Ask the Match" injects strictly Postgres-computed `MatchFactSheet` aggregates and refuses unanswerable questions (`answerable: false`).
