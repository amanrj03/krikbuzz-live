import { Redis } from "ioredis";
import { EventEmitter } from "node:events";
import type { WSServerEvent } from "@krikbuzz/shared";
import { config } from "../config/env.js";

export type MatchEventHandler = (matchId: string, event: WSServerEvent) => void;

const localEmitter = new EventEmitter();
localEmitter.setMaxListeners(100);

let pubClient: Redis | null = null;
let subClient: Redis | null = null;
let redisReady = false;
let redisConnectedOnce = false;

export function getRedisClient(): Redis | null {
  return redisReady ? pubClient : null;
}

export function isRedisAvailable(): boolean {
  return redisReady;
}

export function matchChannel(matchId: string): string {
  return `match:${matchId}:events`;
}

export async function initRedis(): Promise<boolean> {
  if (pubClient && subClient) return redisReady;
  try {
    pubClient = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      retryStrategy: (times) => Math.min(times * 250, 3000),
    });
    subClient = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      retryStrategy: (times) => Math.min(times * 250, 3000),
    });

    pubClient.on("error", (err) => {
      if (redisConnectedOnce) {
        console.warn("[redis:pub] error:", err.message);
      }
      redisReady = false;
    });
    subClient.on("error", (err) => {
      if (redisConnectedOnce) {
        console.warn("[redis:sub] error:", err.message);
      }
      redisReady = false;
    });
    pubClient.on("ready", () => {
      redisReady = true;
      redisConnectedOnce = true;
    });

    await pubClient.connect();
    await subClient.connect();
    await subClient.psubscribe("match:*:events");

    subClient.on("pmessage", (_pattern, channel, message) => {
      const parts = channel.split(":");
      if (parts.length < 3) return;
      const matchId = parts[1];
      try {
        const event = JSON.parse(message) as WSServerEvent;
        localEmitter.emit("event", matchId, event);
      } catch (err) {
        console.warn("[redis:sub] failed to parse message:", err);
      }
    });

    redisReady = true;
    redisConnectedOnce = true;
    console.log(`[redis] connected (${config.redisUrl}) on instance ${config.instanceId}`);
    return true;
  } catch (err) {
    console.warn("[redis] unavailable, falling back to in-process bus:", (err as Error).message);
    redisReady = false;
    return false;
  }
}

export function onMatchEvent(handler: MatchEventHandler): () => void {
  localEmitter.on("event", handler);
  return () => localEmitter.off("event", handler);
}

/**
 * Publishes an event to all API instances via Redis Pub/Sub.
 * Falls back cleanly to in-process EventEmitter if Redis is unreachable.
 */
export async function publishMatchEvent(matchId: string, event: WSServerEvent): Promise<void> {
  if (redisReady && pubClient) {
    try {
      await pubClient.publish(matchChannel(matchId), JSON.stringify(event));
      return;
    } catch (err) {
      console.warn("[redis] publish failed, falling back locally:", (err as Error).message);
    }
  }
  localEmitter.emit("event", matchId, event);
}

/**
 * Attempts to acquire or renew a distributed leader lock for running the demo simulator.
 * When Redis is unavailable, returns true so single-instance local dev still runs.
 */
export async function acquireOrRenewLeaderLock(key: string, ttlMs: number): Promise<boolean> {
  if (!redisReady || !pubClient) return true;
  try {
    const acquired = await pubClient.set(key, config.instanceId, "PX", ttlMs, "NX");
    if (acquired === "OK") return true;

    const currentHolder = await pubClient.get(key);
    if (currentHolder === config.instanceId) {
      await pubClient.pexpire(key, ttlMs);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  try {
    if (subClient) {
      await subClient.quit();
      subClient = null;
    }
    if (pubClient) {
      await pubClient.quit();
      pubClient = null;
    }
  } catch {
    // ignore close errors
  } finally {
    redisReady = false;
  }
}
