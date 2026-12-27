import { Router } from "express";
import { ChatCreateSchema, type ChatMessageDTO } from "@krikbuzz/shared";
import { prisma } from "../../db/prisma.js";
import { getRedisClient, publishMatchEvent } from "../../db/redis.js";
import { requireAuth } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/error.js";
import { moderateChatMessage } from "../ai/ai.service.js";

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10_000;

// In-memory sliding window fallback when Redis is unavailable (e.g., unit tests without Redis)
const localRateBuckets = new Map<string, number[]>();

export function resetLocalChatRateLimits(): void {
  localRateBuckets.clear();
}

async function checkChatRateLimit(userId: string): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const redis = getRedisClient();

  if (redis) {
    try {
      const key = `ratelimit:chat:${userId}`;
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const pipeline = redis.pipeline();
      pipeline.zremrangebyscore(key, 0, windowStart);
      pipeline.zcard(key);
      const preRes = await pipeline.exec();
      const currentCount = Number(preRes?.[1]?.[1] ?? 0);

      if (currentCount >= RATE_LIMIT_MAX) {
        const oldest = await redis.zrange(key, 0, 0, "WITHSCORES");
        const oldestTs = oldest.length >= 2 ? Number(oldest[1]) : now;
        const retryAfterMs = Math.max(1000, RATE_LIMIT_WINDOW_MS - (now - oldestTs));
        return { allowed: false, retryAfterSec: Math.ceil(retryAfterMs / 1000) };
      }

      await redis.multi().zadd(key, now, member).pexpire(key, RATE_LIMIT_WINDOW_MS + 1000).exec();
      return { allowed: true, retryAfterSec: 0 };
    } catch {
      // Fallback to in-memory limiter if Redis hiccups
    }
  }

  const timestamps = (localRateBuckets.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (timestamps.length >= RATE_LIMIT_MAX) {
    const oldestTs = timestamps[0];
    const retryAfterMs = Math.max(1000, RATE_LIMIT_WINDOW_MS - (now - oldestTs));
    localRateBuckets.set(userId, timestamps);
    return { allowed: false, retryAfterSec: Math.ceil(retryAfterMs / 1000) };
  }
  timestamps.push(now);
  localRateBuckets.set(userId, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

export const chatRouter = Router();

chatRouter.get("/matches/:id/chat", async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    const rawLimit = typeof req.query.limit === "string" ? Number.parseInt(req.query.limit, 10) : 50;
    const limit = Math.max(1, Math.min(200, Number.isFinite(rawLimit) ? rawLimit : 50));

    const messages = await prisma.chatMessage.findMany({
      where: { matchId },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    res.json({
      messages: messages.reverse().map((m) => ({
        type: "chat" as const,
        id: m.id,
        matchId: m.matchId,
        userId: m.userId,
        userName: m.userName,
        userRole: m.userRole,
        text: m.text,
        createdAt: m.createdAt.toISOString(),
        serverTs: m.createdAt.getTime(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

chatRouter.post("/matches/:id/chat", requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const user = req.user!;
    const { text } = ChatCreateSchema.parse(req.body);

    const match = await prisma.match.findUnique({ where: { id: matchId }, select: { id: true } });
    if (!match) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    // 1. Sliding-window rate limit: 5 messages per 10 seconds per user
    const rate = await checkChatRateLimit(user.sub);
    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      res.status(429).json({
        error: "Rate limit exceeded. Maximum 5 messages per 10 seconds.",
        retryAfterSec: rate.retryAfterSec,
      });
      return;
    }

    // 2. AI Moderation before persisting or broadcasting
    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      res.status(422).json({
        error: "Message blocked by AI moderation.",
        reason: moderation.reason || "Message violates community guidelines.",
        category: moderation.category || "policy_violation",
      });
      return;
    }

    // 3. Persist & broadcast via Redis Pub/Sub
    const saved = await prisma.chatMessage.create({
      data: {
        matchId,
        userId: user.sub,
        userName: user.name,
        userRole: user.role,
        text,
      },
    });

    const event: ChatMessageDTO = {
      type: "chat",
      id: saved.id,
      matchId: saved.matchId,
      userId: saved.userId,
      userName: saved.userName,
      userRole: saved.userRole,
      text: saved.text,
      createdAt: saved.createdAt.toISOString(),
      serverTs: Date.now(),
    };

    await publishMatchEvent(matchId, event);
    res.status(201).json({ message: event });
  } catch (err) {
    next(err);
  }
});
