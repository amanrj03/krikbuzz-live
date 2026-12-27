import {
  scorePrediction,
  type LeaderboardEntryDTO,
  type LeaderboardEventDTO,
  type PredictionBucket,
} from "@krikbuzz/shared";
import { prisma } from "../../db/prisma.js";
import { publishMatchEvent } from "../../db/redis.js";

/**
 * Computes ranked leaderboard entries for a match cycle.
 */
export async function getLeaderboardEntries(
  matchId: string,
  cycleNumber?: number
): Promise<{ cycleNumber: number; entries: LeaderboardEntryDTO[] }> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  const targetCycle = cycleNumber ?? match?.cycleNumber ?? 1;

  const predictions = await prisma.prediction.findMany({
    where: { matchId, cycleNumber: targetCycle },
    include: {
      user: { select: { id: true, name: true } },
    },
  });

  const byUser = new Map<
    string,
    {
      userId: string;
      userName: string;
      points: number;
      exactHits: number;
      adjacentHits: number;
      totalPredictions: number;
      scoredPredictions: number;
    }
  >();

  for (const p of predictions) {
    let entry = byUser.get(p.userId);
    if (!entry) {
      entry = {
        userId: p.userId,
        userName: p.user.name,
        points: 0,
        exactHits: 0,
        adjacentHits: 0,
        totalPredictions: 0,
        scoredPredictions: 0,
      };
      byUser.set(p.userId, entry);
    }
    entry.totalPredictions += 1;
    if (p.status === "scored") {
      entry.scoredPredictions += 1;
      entry.points += p.points;
      if (p.points === 10) entry.exactHits += 1;
      else if (p.points === 3) entry.adjacentHits += 1;
    }
  }

  const sorted = Array.from(byUser.values()).sort(
    (a, b) =>
      b.points - a.points ||
      b.exactHits - a.exactHits ||
      b.adjacentHits - a.adjacentHits ||
      a.userName.localeCompare(b.userName)
  );

  const entries: LeaderboardEntryDTO[] = sorted.map((e, idx) => ({
    rank: idx + 1,
    ...e,
  }));

  return { cycleNumber: targetCycle, entries };
}

/**
 * Scores all pending predictions for a completed over (1-based `overNumber`),
 * persists points, and broadcasts the updated leaderboard via Redis Pub/Sub.
 */
export async function scoreCompletedOver(params: {
  matchId: string;
  cycleNumber: number;
  innings: number;
  overNumber: number;
}): Promise<void> {
  const { matchId, cycleNumber, innings, overNumber } = params;

  const overBalls = await prisma.ball.findMany({
    where: { matchId, cycleNumber, innings, overNumber },
    select: { totalRuns: true },
  });

  if (overBalls.length === 0) return;
  const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);

  const pending = await prisma.prediction.findMany({
    where: {
      matchId,
      cycleNumber,
      innings,
      overNumber,
      status: "pending",
    },
  });

  if (pending.length === 0) return;

  const now = new Date();
  let lastBucket: PredictionBucket = "0-5";

  await prisma.$transaction(
    pending.map((p) => {
      const scored = scorePrediction(p.bucket as PredictionBucket, actualRuns);
      lastBucket = scored.actualBucket;
      return prisma.prediction.update({
        where: { id: p.id },
        data: {
          actualRuns,
          actualBucket: scored.actualBucket,
          points: scored.points,
          status: "scored",
          scoredAt: now,
        },
      });
    })
  );

  const { entries } = await getLeaderboardEntries(matchId, cycleNumber);
  const event: LeaderboardEventDTO = {
    type: "leaderboard",
    matchId,
    cycleNumber,
    innings,
    scoredOver: overNumber,
    actualRuns,
    actualBucket: lastBucket,
    entries,
    serverTs: Date.now(),
  };

  await publishMatchEvent(matchId, event);
}
