import http from "node:http";
import { createApp } from "./app.js";
import { config } from "./config/env.js";
import { ensureSeedData } from "./db/bootstrap.js";
import { prisma } from "./db/prisma.js";
import { closeRedis, initRedis } from "./db/redis.js";
import { resolveAIProvider } from "./modules/ai/ai.service.js";
import { startDemoSimulator, stopDemoSimulator } from "./modules/simulator/simulator.service.js";
import { attachWebSocketHub } from "./ws/hub.js";

async function bootstrap() {
  // 1. Connect to Postgres & auto-seed admin + demo match
  await prisma.$connect();
  await ensureSeedData();
  console.log(`[db] connected & auto-seeded (admin: ${config.adminEmail}, match: demo)`);

  // 2. Connect to Redis Pub/Sub (falls back gracefully to in-process bus if unreachable)
  await initRedis();

  // 3. Create Express app + HTTP server + WebSocket Hub
  const app = createApp();
  const server = http.createServer(app);
  const wsHub = attachWebSocketHub(server);

  server.listen(config.port, "0.0.0.0", () => {
    console.log(
      `[api] Krikbuzz Live listening on :${config.port} (instance=${config.instanceId}, ai=${resolveAIProvider()})`
    );
    // 4. Start always-live `demo` ball simulator (Redis leader-locked across instances)
    startDemoSimulator();
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`[api] received ${signal}, shutting down...`);
    stopDemoSimulator();
    wsHub.close();
    server.close(async () => {
      await closeRedis();
      await prisma.$disconnect();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  console.error("[api] fatal bootstrap error:", err);
  process.exit(1);
});
