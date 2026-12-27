import { Router } from "express";
import { PredictionCreateSchema, getNextOverNumber } from "@krikbuzz/shared";
import { prisma } from "../../db/prisma.js";
import { optionalAuth, requireAuth } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/error.js";
import { getLeaderboardEntries } from "./predictions.service.js";

export const predictionsRouter = Router();

predictionsRouter.post("/matches/:id/predictions", requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const userId = req.user!.sub;
    const { innings, over, bucket } = PredictionCreateSchema.parse(req.body);

    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    if (over < 1 || over > match.oversPerInnings) {
      throw new HttpError(
        400,
        `Over must be between 1 and ${match.oversPerInnings} (1-based indexing).`
      );
    }

    if (match.status === "completed") {
      throw new HttpError(409, "Match is completed. Wait for the next cycle to predict.");
    }

    if (innings < match.currentInnings) {
      throw new HttpError(409, `Innings ${innings} is already complete and locked.`);
    }

    // Lock predictions the instant the first ball of over N is bowled (even a wide/no-ball)
    const firstBallOfOver = await prisma.ball.findFirst({
      where: {
        matchId,
        cycleNumber: match.cycleNumber,
        innings,
        overNumber: over,
      },
      select: { id: true, seq: true },
    });

    if (firstBallOfOver) {
      throw new HttpError(
        409,
        `Predictions for Innings ${innings}, Over ${over} are locked because the over has already started.`
      );
    }

    // Also guard if the current innings has already progressed past this over
    if (innings === match.currentInnings) {
      const currentNextOver = getNextOverNumber(match.legalBalls);
      if (over < currentNextOver) {
        throw new HttpError(
          409,
          `Predictions for Innings ${innings}, Over ${over} are closed.`
        );
      }
    }

    // Unique constraint (match_id, cycle_number, user_id, innings, over_number) prevents double predictions
    const existing = await prisma.prediction.findUnique({
      where: {
        matchId_cycleNumber_userId_innings_overNumber: {
          matchId,
          cycleNumber: match.cycleNumber,
          userId,
          innings,
          overNumber: over,
        },
      },
    });

    if (existing) {
      throw new HttpError(
        409,
        `You already submitted a prediction for Innings ${innings}, Over ${over}.`
      );
    }

    const prediction = await prisma.prediction.create({
      data: {
        matchId,
        cycleNumber: match.cycleNumber,
        userId,
        innings,
        overNumber: over,
        bucket,
        status: "pending",
      },
    });

    res.status(201).json({
      prediction: {
        id: prediction.id,
        matchId: prediction.matchId,
        cycleNumber: prediction.cycleNumber,
        innings: prediction.innings,
        over: prediction.overNumber, // 1-based
        bucket: prediction.bucket,
        status: prediction.status,
        points: prediction.points,
        createdAt: prediction.createdAt.toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

predictionsRouter.get("/matches/:id/predictions/me", requireAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    const list = await prisma.prediction.findMany({
      where: {
        matchId,
        cycleNumber: match.cycleNumber,
        userId: req.user!.sub,
      },
      orderBy: [{ innings: "asc" }, { overNumber: "asc" }],
    });

    res.json({
      cycleNumber: match.cycleNumber,
      predictions: list.map((p) => ({
        id: p.id,
        innings: p.innings,
        over: p.overNumber,
        bucket: p.bucket,
        actualRuns: p.actualRuns,
        actualBucket: p.actualBucket,
        points: p.points,
        status: p.status,
        createdAt: p.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

predictionsRouter.get("/matches/:id/leaderboard", optionalAuth, async (req, res, next) => {
  try {
    const matchId = String(req.params.id);
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    const { cycleNumber, entries } = await getLeaderboardEntries(matchId, match.cycleNumber);
    res.json({
      matchId,
      cycleNumber,
      leaderboard: entries,
    });
  } catch (err) {
    next(err);
  }
});
