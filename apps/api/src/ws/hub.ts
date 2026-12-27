import type { Server as HttpServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import {
  mergeAndSortBySeq,
  ReactionEmojiSchema,
  type ReactionEmoji,
  type ReactionEventDTO,
  type SnapshotEventDTO,
  type WSServerEvent,
} from "@krikbuzz/shared";
import { config } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { onMatchEvent, publishMatchEvent } from "../db/redis.js";
import { toBallEventDTO, toMatchDTO } from "../modules/matches/mappers.js";

type ClientState = "CATCHING_UP" | "DRAINING" | "LIVE";

interface ManagedSocket {
  ws: WebSocket;
  matchId: string;
  state: ClientState;
  lastSentSeq: number;
  buffer: WSServerEvent[];
  isAlive: boolean;
}

const MAX_BUFFER_SIZE = 2000;
const REACTION_WINDOW_MS = 1000;
const REACTION_MAX_PER_SEC = 4;
const REACTION_BATCH_MS = 200;

export function attachWebSocketHub(server: HttpServer): {
  wss: WebSocketServer;
  close: () => void;
  getClientCount: (matchId?: string) => number;
} {
  const wss = new WebSocketServer({ server, path: "/ws" });
  const rooms = new Map<string, Set<ManagedSocket>>();

  // Lightweight micro-batched Crowd Pulse aggregator so reactions never contend with ball fan-out
  const pendingReactions = new Map<string, Map<ReactionEmoji, number>>();
  const reactionFlushTimer = setInterval(() => {
    if (pendingReactions.size === 0) return;
    const snapshot = Array.from(pendingReactions.entries());
    pendingReactions.clear();
    const now = Date.now();
    for (const [matchId, counts] of snapshot) {
      for (const [emoji, count] of counts.entries()) {
        const evt: ReactionEventDTO = {
          type: "reaction",
          matchId,
          emoji,
          count,
          serverTs: now,
        };
        void publishMatchEvent(matchId, evt);
      }
    }
  }, REACTION_BATCH_MS);

  function addToRoom(client: ManagedSocket) {
    let set = rooms.get(client.matchId);
    if (!set) {
      set = new Set();
      rooms.set(client.matchId, set);
    }
    set.add(client);
  }

  function removeFromRoom(client: ManagedSocket) {
    const set = rooms.get(client.matchId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      rooms.delete(client.matchId);
    }
  }

  function sendJSON(ws: WebSocket, payload: WSServerEvent) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  // Subscribe once to the Redis Pub/Sub event emitter and fan out to local room sockets
  const unsubscribe = onMatchEvent((matchId, event) => {
    const room = rooms.get(matchId);
    if (!room || room.size === 0) return;

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.state === "CATCHING_UP" || client.state === "DRAINING") {
        // Buffer all incoming live events while DB replay is running so zero balls are missed
        if (client.buffer.length < MAX_BUFFER_SIZE) {
          client.buffer.push(event);
        }
        continue;
      }

      // LIVE state: strictly deduplicate ball events by seq
      if (event.type === "ball") {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      sendJSON(client.ws, event);
    }
  });

  wss.on("connection", (ws, req) => {
    const url = new URL(req.url || "/ws", "http://localhost");
    // Accept `matchId` (spec) and defensively accept `matchld` typo
    const matchId =
      url.searchParams.get("matchId")?.trim() ||
      url.searchParams.get("matchld")?.trim() ||
      "demo";

    const rawSince = url.searchParams.get("since");
    const hasExplicitSince = rawSince !== null && rawSince.trim() !== "";
    const parsedSince = hasExplicitSince ? Number.parseInt(rawSince, 10) : NaN;
    const requestedSince =
      Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : null;

    const client: ManagedSocket = {
      ws,
      matchId,
      state: "CATCHING_UP",
      lastSentSeq: requestedSince ?? 0,
      buffer: [],
      isAlive: true,
    };

    // Register immediately BEFORE awaiting Postgres so live Pub/Sub events get buffered!
    addToRoom(client);

    // Lightweight per-socket reaction rate limit window
    let reactionTimestamps: number[] = [];
    ws.on("message", (raw) => {
      try {
        const parsed = JSON.parse(String(raw)) as { type?: string; emoji?: unknown };
        if (parsed.type !== "reaction") return;
        const emojiCheck = ReactionEmojiSchema.safeParse(parsed.emoji);
        if (!emojiCheck.success) return;

        const now = Date.now();
        reactionTimestamps = reactionTimestamps.filter((ts) => now - ts < REACTION_WINDOW_MS);
        if (reactionTimestamps.length >= REACTION_MAX_PER_SEC) return;
        reactionTimestamps.push(now);

        let matchCounts = pendingReactions.get(matchId);
        if (!matchCounts) {
          matchCounts = new Map();
          pendingReactions.set(matchId, matchCounts);
        }
        matchCounts.set(emojiCheck.data, (matchCounts.get(emojiCheck.data) ?? 0) + 1);
      } catch {
        // ignore malformed inbound frames
      }
    });

    ws.on("pong", () => {
      client.isAlive = true;
    });

    ws.on("close", () => {
      removeFromRoom(client);
    });

    ws.on("error", () => {
      removeFromRoom(client);
    });

    // Execute guaranteed catch-up & replay protocol
    void (async () => {
      try {
        const match = await prisma.match.findUnique({ where: { id: matchId } });
        if (!match) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.close(1008, `Match '${matchId}' not found`);
          }
          return;
        }

        // Send initial match snapshot so UI hydrates immediately
        const snapshot: SnapshotEventDTO = {
          type: "snapshot",
          matchId,
          match: toMatchDTO(match),
          lastSeq: match.lastSeq,
          instanceId: config.instanceId,
          serverTs: Date.now(),
        };
        sendJSON(ws, snapshot);

        if (requestedSince !== null) {
          // 1. Fetch all missed balls strictly after `since` in ascending seq order
          const missedRows = await prisma.ball.findMany({
            where: {
              matchId,
              seq: { gt: requestedSince },
            },
            orderBy: { seq: "asc" },
          });

          const missedBallEvents = missedRows.map((b) =>
            toBallEventDTO(b, {
              target: b.innings === 2 ? match.targetRuns : null,
              maxOvers: match.oversPerInnings,
            })
          );

          // 2. Drain & deduplicate DB rows + any buffered live ball events
          client.state = "DRAINING";
          const bufferedBalls = client.buffer.filter(
            (e): e is Extract<WSServerEvent, { type: "ball" }> => e.type === "ball"
          );
          const nonBallEvents = client.buffer.filter((e) => e.type !== "ball");
          client.buffer = [];

          const { ordered, nextLastSeq } = mergeAndSortBySeq(
            client.lastSentSeq,
            missedBallEvents,
            bufferedBalls
          );

          for (const ballEvent of ordered) {
            sendJSON(ws, ballEvent);
          }
          client.lastSentSeq = nextLastSeq;

          // Flush any non-ball events (commentary, chat, leaderboard, summary) buffered during catch-up
          for (const evt of nonBallEvents) {
            sendJSON(ws, evt);
          }

          // Final synchronous drain pass to close the race window before switching to LIVE
          while (client.buffer.length > 0) {
            const extra = client.buffer;
            client.buffer = [];
            for (const evt of extra) {
              if (evt.type === "ball") {
                if (evt.seq <= client.lastSentSeq) continue;
                client.lastSentSeq = evt.seq;
              }
              sendJSON(ws, evt);
            }
          }
        } else {
          // Fresh viewer without `since`: jump to current match seq and flush any buffered live events
          client.lastSentSeq = match.lastSeq;
          client.state = "DRAINING";
          while (client.buffer.length > 0) {
            const extra = client.buffer;
            client.buffer = [];
            for (const evt of extra) {
              if (evt.type === "ball") {
                if (evt.seq <= client.lastSentSeq) continue;
                client.lastSentSeq = evt.seq;
              }
              sendJSON(ws, evt);
            }
          }
        }

        client.state = "LIVE";
      } catch (err) {
        console.error("[ws] catch-up error:", (err as Error).message);
        if (ws.readyState === WebSocket.OPEN) {
          ws.close(1011, "Replay initialization failed");
        }
      }
    })();
  });

  // Periodic ping/pong heartbeat to evict dead sockets
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.ws.terminate();
          removeFromRoom(client);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }
  }, 30_000);

  return {
    wss,
    getClientCount: (matchId?: string) => {
      if (matchId) return rooms.get(matchId)?.size ?? 0;
      let total = 0;
      for (const room of rooms.values()) total += room.size;
      return total;
    },
    close: () => {
      clearInterval(heartbeat);
      clearInterval(reactionFlushTimer);
      unsubscribe();
      wss.close();
    },
  };
}
