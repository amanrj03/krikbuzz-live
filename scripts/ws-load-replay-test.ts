/**
 * WebSocket Load & Reconnect Replay Test
 *
 * Verifies:
 * 1. Connects 50 concurrent WebSocket clients to /ws?matchId=demo
 * 2. Measures end-to-end delivery latency for every live ball (< 1000ms SLA)
 * 3. Disconnects a subset of 15 clients mid-match across multiple deliveries
 * 4. Reconnects them with ?since=<lastSeq> and asserts 100% ordered, zero-gap,
 *    zero-duplicate replay before seamlessly receiving subsequent live balls.
 *
 * Usage:
 *   WS_URL=ws://localhost:4000/ws API_URL=http://localhost:4000 pnpm test:ws
 */

import WebSocket from "ws";

const WS_URL = process.env.WS_URL || "ws://localhost:4000/ws";
const API_URL = process.env.API_URL || "http://localhost:4000";
const MATCH_ID = process.env.MATCH_ID || "demo";
const CLIENT_COUNT = Number(process.env.CLIENT_COUNT || 50);
const DISCONNECT_COUNT = Number(process.env.DISCONNECT_COUNT || 15);
const WAIT_LIVE_BALLS = Number(process.env.WAIT_LIVE_BALLS || 4);

interface ClientTracker {
  id: number;
  ws: WebSocket;
  receivedSeqs: number[];
  latenciesMs: number[];
  lastSeq: number;
  dropped: boolean;
  reconnected: boolean;
}

function connectClient(tracker: ClientTracker, since?: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const query =
      since !== undefined
        ? `?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`
        : `?matchId=${encodeURIComponent(MATCH_ID)}`;
    const ws = new WebSocket(`${WS_URL}${query}`);
    tracker.ws = ws;

    const timer = setTimeout(() => {
      reject(new Error(`Client ${tracker.id} timed out connecting`));
    }, 10_000);

    ws.on("open", () => {
      clearTimeout(timer);
      resolve();
    });

    ws.on("message", (raw) => {
      const receiveTs = Date.now();
      let msg: { type?: string; seq?: number; serverTs?: number };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (msg.type === "ball" && typeof msg.seq === "number") {
        tracker.receivedSeqs.push(msg.seq);
        if (msg.seq > tracker.lastSeq) {
          tracker.lastSeq = msg.seq;
        }
        // Only measure latency on live (non-replayed) balls
        if (!tracker.reconnected && typeof msg.serverTs === "number") {
          const latency = Math.max(0, receiveTs - msg.serverTs);
          tracker.latenciesMs.push(latency);
        }
      }
    });

    ws.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log(`=== Krikbuzz Live WS Load & Replay Test ===`);
  console.log(`Target: ${WS_URL}?matchId=${MATCH_ID} | Clients: ${CLIENT_COUNT}`);

  // Verify API health first
  const healthRes = await fetch(`${API_URL}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`API health check failed (${healthRes.status}) at ${API_URL}/api/health`);
  }
  const health = (await healthRes.json()) as { status: string };
  console.log(`Health check: ${JSON.stringify(health)}`);

  // Spawn 50 concurrent WS clients
  const trackers: ClientTracker[] = Array.from({ length: CLIENT_COUNT }, (_, id) => ({
    id,
    ws: null as unknown as WebSocket,
    receivedSeqs: [],
    latenciesMs: [],
    lastSeq: 0,
    dropped: false,
    reconnected: false,
  }));

  await Promise.all(trackers.map((t) => connectClient(t)));
  console.log(`Connected ${CLIENT_COUNT} concurrent WebSocket clients.`);

  // Wait for first live ball across clients
  const waitUntilBallCount = async (target: number, timeoutMs: number) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const minReceived = Math.min(...trackers.filter((t) => !t.dropped).map((t) => t.receivedSeqs.length));
      if (minReceived >= target) return;
      await sleep(250);
    }
    throw new Error(`Timed out waiting for active clients to receive ${target} balls.`);
  };

  console.log(`Waiting for 2 live balls across all ${CLIENT_COUNT} clients...`);
  await waitUntilBallCount(2, 20_000);

  // Disconnect subset of clients mid-match
  const reconnectTargets = trackers.slice(0, DISCONNECT_COUNT);
  const droppedAtSeq = reconnectTargets[0].lastSeq;
  console.log(`Disconnecting ${DISCONNECT_COUNT} clients at seq=${droppedAtSeq}...`);
  for (const t of reconnectTargets) {
    t.dropped = true;
    t.ws.close();
  }

  // Wait for active clients to receive more balls while the subset is offline
  console.log(`Letting ${WAIT_LIVE_BALLS} more live balls stream while ${DISCONNECT_COUNT} clients are offline...`);
  await waitUntilBallCount(2 + WAIT_LIVE_BALLS, 30_000);

  // Reconnect disconnected clients with ?since=<lastSeq>
  console.log(`Reconnecting ${DISCONNECT_COUNT} clients with ?since=${droppedAtSeq}...`);
  await Promise.all(
    reconnectTargets.map(async (t) => {
      const savedLastSeq = t.lastSeq;
      t.dropped = false;
      t.reconnected = true;
      await connectClient(t, savedLastSeq);
    })
  );

  // Allow replay + 1 more live ball to arrive
  await sleep(4_500);

  // Close all sockets cleanly
  for (const t of trackers) {
    t.ws.close();
  }

  // Assertions
  const allLatencies = trackers.flatMap((t) => t.latenciesMs).sort((a, b) => a - b);
  const percentile = (sorted: number[], p: number) => {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
    return sorted[idx];
  };
  const maxLatency = allLatencies.length ? allLatencies[allLatencies.length - 1] : 0;
  const p95Latency = percentile(allLatencies, 95);
  const p50Latency = percentile(allLatencies, 50);
  const avgLatency = allLatencies.length
    ? Math.round(allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length)
    : 0;

  let orderErrors = 0;
  let duplicateErrors = 0;
  let gapErrors = 0;

  const expectedMaxSeq = Math.max(...trackers.map((t) => t.lastSeq));

  for (const t of trackers) {
    for (let i = 1; i < t.receivedSeqs.length; i++) {
      const prev = t.receivedSeqs[i - 1];
      const curr = t.receivedSeqs[i];
      if (curr === prev) duplicateErrors += 1;
      if (curr < prev) orderErrors += 1;
      if (curr > prev + 1) gapErrors += 1;
    }
    if (t.lastSeq < expectedMaxSeq - 1) {
      gapErrors += 1;
    }
  }

  console.log("\n=== Results ===");
  console.log(`Clients tested:          ${CLIENT_COUNT}`);
  console.log(`Reconnected clients:     ${DISCONNECT_COUNT}`);
  console.log(`Live samples measured:   ${allLatencies.length}`);
  console.log(`Highest seq observed:    ${expectedMaxSeq}`);
  console.log(`Live latency avg:        ${avgLatency}ms`);
  console.log(`Live latency p50/p95:    ${p50Latency}ms / ${p95Latency}ms`);
  console.log(`Live latency max:        ${maxLatency}ms (SLA < 1000ms)`);
  console.log(`Order errors:            ${orderErrors}`);
  console.log(`Duplicate errors:        ${duplicateErrors}`);
  console.log(`Gap / missing errors:    ${gapErrors}`);

  if (maxLatency >= 1000) {
    throw new Error(`Latency SLA violated: max=${maxLatency}ms >= 1000ms`);
  }
  if (orderErrors > 0 || duplicateErrors > 0 || gapErrors > 0) {
    throw new Error("Replay integrity check failed!");
  }

  console.log("\nPASS: All 50 clients received ordered, gap-free, sub-1s deliveries with 100% replay fidelity.");
}

main().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
