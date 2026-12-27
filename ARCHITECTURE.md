# Krikbuzz Live — Architecture & Engineering Design

## 1. System Diagram

```mermaid
flowchart LR
    subgraph Client["Mobile-First PWA (Next.js 15)"]
        UI["Broadcast Light UI\n(Worm Graph, Scorecard, Chat, Ask)"]
        IDB[("IndexedDB\n(Offline Scorecard + Cycle Balls)")]
        SW["Service Worker\n(/sw.js + manifest.json)"]
        UI <--> IDB
        UI <--> SW
    end

    subgraph Edge["Load Balancer (G1 Scale-Out)"]
        Nginx["Nginx (Docker DNS 127.0.0.11\n+ split_clients 50/50 + /ws Upgrade)"]
    end

    subgraph Compute["Stateless API + WS Hub (2 Instances)"]
        API1["api-1 (Express + ws)"]
        API2["api-2 (Express + ws)"]
        Sim["Always-Live Simulator\n(id: demo, Redis leader lock)"]
        AI["AI Adapter (Groq / Gemini\n+ 60s Cooldown + Fallback)"]
    end

    subgraph Data["State & Messaging"]
        PG[("PostgreSQL 16 (Prisma ORM)\nSource of Truth")]
        Redis[("Redis 7\nPub/Sub · Rate Limiter · Leader Lock")]
    end

    UI <-->|"HTTPS REST + WSS /ws"| Nginx
    Nginx <--> API1 & API2
    Sim -->|"1. Atomic TX (seq + ball)"| PG
    Sim -->|"2. PUBLISH match:id:events"| Redis
    API1 & API2 <-->|"PSUBSCRIBE match:*:events"| Redis
    API1 & API2 <-->|"Auth, Replay, Scorecard, Predictions"| PG
    API1 & API2 -.->|"Async Commentary, Summaries,\nAsk Q&A, Chat Moderation"| AI
```

---

## 2. Data Model (`apps/api/prisma/schema.prisma`)

| Table | Key Columns | Constraints & Indexes | Purpose |
|---|---|---|---|
| `users` | `id`, `email`, `password_hash`, `name`, `role` (`fan` \| `admin`), `created_at` | `UNIQUE(email)` | Server-enforced RBAC accounts (bcrypt cost 10). Public signup always sets `role = 'fan'`. |
| `matches` | `id`, `title`, `team_a`, `team_b`, `overs_per_innings`, `status`, `current_innings`, `cycle_number`, `last_seq`, `runs`, `wickets`, `legal_balls`, `target_runs`, `first_innings_json`, `simulator_state`, `innings_summaries` | `PK(id)` | Live match header + atomic monotonic `last_seq` counter + JSON state for restarts. |
| `balls` | `id`, `match_id`, `cycle_number`, `seq`, `innings`, `over_number` (**1-based**), `ball_in_over`, `is_legal`, `runs_batter`, `runs_extras`, `extra_type`, `total_runs`, `is_wicket`, `wicket_type`, `dismissed_batter`, `striker`, `non_striker`, `bowler`, `score_runs`, `score_wickets`, `score_legal_balls`, `run_rate`, `commentary` | `UNIQUE(match_id, seq)`, `INDEX(match_id, cycle_number, innings, over_number)`, `INDEX(match_id, seq)` | Authoritative append-only delivery log. Drives replay, full 2-team Scorecard, Worm graph, and AI fact sheets. |
| `predictions` | `id`, `match_id`, `cycle_number`, `user_id`, `innings`, `over_number` (**1-based**), `bucket` (`0-5` \| `6-10` \| `11+`), `actual_runs`, `actual_bucket`, `points`, `status` | `UNIQUE(match_id, cycle_number, user_id, innings, over_number)` | Guarantees one prediction per fan per over at the database layer. |
| `chat_messages` | `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at` | `INDEX(match_id, created_at DESC)` | Persisted moderated fan chat messages per match. |

### Why `cycle_number` + Monotonic `last_seq`?
The always-live `demo` match loops continuously after each 5-over game concludes. Resetting `last_seq` back to `0` would break reconnecting WebSocket clients and automated replay tests. Instead, **`last_seq` increments monotonically forever**, while **`cycle_number` increments by `1`** for each fresh match—keeping per-cycle scorecards, Worm graphs, and `UNIQUE` prediction constraints completely isolated.

---

## 3. Core Engineering Mechanics

### A. Zero-Gap WebSocket Reconnect Replay (`apps/api/src/ws/hub.ts`)
Each delivery is committed inside a single PostgreSQL transaction (`UPDATE matches SET last_seq = last_seq + 1` + `INSERT INTO balls`) *before* publishing to Redis Pub/Sub (`publishMatchEvent`).

Every socket connecting to `/ws?matchId=<id>&since=<seq>` (also defensively accepting `matchld`) runs a **3-phase state machine**:
1. **`CATCHING_UP`:** Registered in the local room *before* querying Postgres. Live Pub/Sub events arriving during the DB query are appended to an in-memory buffer (`MAX_BUFFER_SIZE = 2000`).
2. **`DRAINING`:** Queries Postgres for `seq > since` ascending, merges DB rows with buffered live balls via `mergeAndSortBySeq` (`packages/shared/src/cricket.ts`), deduplicates against `lastSentSeq`, flushes in strict order, and runs a synchronous drain loop to close the transition race.
3. **`LIVE`:** Streams only ball frames with `seq > lastSentSeq`.

### B. Multi-Instance Scaling & Redis Leader Election (`apps/api/src/db/redis.ts`)
- Both `api-1` and `api-2` subscribe via `PSUBSCRIBE match:*:events`.
- Only **one** instance runs the `demo` simulator at any time via a renewable Redis distributed lock (`SET lock:simulator:demo <instanceId> NX PX <ttl>`).
- Nginx uses Docker's embedded DNS resolver (`resolver 127.0.0.11 valid=10s ipv6=off;`) and `split_clients` so recreated containers never leave stale upstream IPs cached.

### C. Predictions, Over-Locking & Leaderboard (`apps/api/src/modules/predictions/`)
- Over numbers are **strictly 1-based** (`1..oversPerInnings`) across simulator, API, DB, and UI.
- Predictions for `(match, innings, over)` lock (`HTTP 409`) the instant the **first ball** of that over is bowled (including wides/no-balls).
- Database `UNIQUE` constraint blocks duplicate picks (`HTTP 409`).
- When an over completes (or innings finishes early), `scoreCompletedOver` awards **10 pts** (exact bucket), **3 pts** (adjacent bucket), or **0 pts** otherwise, then publishes `{ type: "leaderboard", ... }` via Redis Pub/Sub.

### D. Fan Chat Rate Limiting & Moderation (`apps/api/src/modules/chat/chat.router.ts`)
- **Sliding-Window Limiter:** Redis sorted set (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD` + `PEXPIRE`) enforces **5 messages per 10 seconds** per user (`HTTP 429` + `Retry-After`). Running rate-limiting *before* LLM moderation protects API quotas from flood attacks.
- **Moderation (`HTTP 422`):** Deterministic profanity/threat/slur/obfuscation filter runs first (0ms latency), followed by LLM JSON moderation when configured. Blocked messages are **never persisted or broadcast**.

### E. Grounded, Non-Blocking AI (`apps/api/src/modules/ai/ai.service.ts`)
- **Ball Commentary:** Triggered asynchronously *after* `{ type: "ball" }` broadcast. Prompt contains strictly that delivery's JSON data. **Smart quota throttling:** live LLM calls fire only on high-leverage moments (`isWicket`, `runsBatter === 4`, `runsBatter === 6`, `isOverComplete`), while routine dots/1s/2s use crisp deterministic commentary.
- **60s Provider Backoff Cooldown:** On `429`/`503`, a provider enters a 60-second cooldown, immediately failing over to the secondary provider or deterministic engine without wasting timeout seconds or flooding logs.
- **Ask the Match:** `buildMatchFactSheet` (`apps/api/src/modules/ask/fact-sheet.ts`) computes exact verified stats directly from Postgres (`battingScorecard` in strict first-appearance order, `bowlingFigures`, `overByOver`, `fallOfWickets`, `extras`). The LLM receives *only* `MATCH_FACTS` and must return `{ answer, answerable, sources }`, refusing out-of-scope questions.
- **G2 Innings Summary:** Automatically generates 3 grounded highlights when an innings concludes.

### F. Crowd Pulse Reactions (`apps/api/src/ws/hub.ts`)
- Inbound `{ type: "reaction", emoji: "🔥" | "👏" | "😱" | "🏏" }` frames are rate-limited (4/sec per socket) and micro-batched every `200ms` per match before publishing via Redis Pub/Sub—keeping ball delivery latency unaffected.

---

## 4. Key Trade-offs

| Decision | Chosen | Alternative | Rationale |
|---|---|---|---|
| **WebSocket library** | Native `ws` | Socket.IO | Minimal framing/memory overhead, sub-10ms fan-out, exact raw JSON contract control. |
| **ORM** | Prisma | Raw SQL / Drizzle | Fast schema migrations, strict typing, clean transactional safety for `last_seq` + `Ball`. |
| **AI Commentary timing** | Async post-broadcast | Blocking pre-broadcast | Guarantees `< 1s` score delivery even if LLM APIs stall or rate-limit. |
| **AI fallback** | Deterministic grounded engine | Hard failure / empty state | Keeps live demos, tests, and free-tier quota spikes 100% functional. |
| **Worm & Manhattan charts** | Pure responsive SVG | Recharts / Chart.js | Zero extra bundle weight, crisp scaling at `390px` mobile, exact wicket halo rendering. |

---

## 5. Scaling to 100,000 Concurrent Fans

1. **Single-node WS memory & fan-out loop (breaks first):** Serializing JSON and calling `ws.send()` 100k times in one Node event loop spikes latency past 1s.
   - *Fix:* Horizontally scale stateless WS edge pods (~5k–10k sockets/pod), pre-serialize each broadcast frame **once** to a `Buffer`, and fan out via hierarchical Redis/NATS/Centrifugo relays.
2. **PostgreSQL reconnect thundering herd:** 20k fans reconnecting after a mobile network blip overwhelm `SELECT * FROM balls WHERE seq > $1`.
   - *Fix:* Serve the recent ~300 deliveries from **Redis Sorted Sets (`ZRANGEBYSCORE`)** or in-memory ring buffers on each WS pod; place PgBouncer + read replicas in front of Postgres for cold history.
3. **Chat & prediction write bursts:** Wicket moments spike writes and moderation latency.
   - *Fix:* Micro-batch chat fan-out (150–250ms), enqueue persistence via Redis Streams/Kafka, run edge classifiers prior to LLM moderation, and use atomic Redis Lua rate-limit scripts.
4. **Single-node Redis Pub/Sub CPU/egress:** Migrate to Redis Cluster / regional fan-out relays or managed WebSocket edge infrastructure (e.g., Centrifugo / Cloudflare Durable Objects).
