import { Router } from "express";
import { buildInningsScorecard, getTeamLineup } from "@krikbuzz/shared";
import { prisma } from "../../db/prisma.js";
import { HttpError } from "../../middleware/error.js";
import { buildMatchFactSheet } from "../ask/fact-sheet.js";
import { toBallEventDTO, toMatchDTO } from "./mappers.js";

export const matchesRouter = Router();

matchesRouter.get("/matches", async (_req, res, next) => {
  try {
    const matches = await prisma.match.findMany({
      orderBy: [{ id: "asc" }],
    });
    res.json({ matches: matches.map(toMatchDTO) });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get("/matches/:id", async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      throw new HttpError(404, `Match '${req.params.id}' not found`);
    }
    const [facts, cycleBalls] = await Promise.all([
      buildMatchFactSheet(match.id),
      prisma.ball.findMany({
        where: { matchId: match.id, cycleNumber: match.cycleNumber },
        orderBy: { seq: "asc" },
      }),
    ]);

    const inn1Scorecard = buildInningsScorecard({
      innings: 1,
      team: match.teamA,
      teamShort: match.teamAShort,
      bowlingTeam: match.teamB,
      playingXI: getTeamLineup(match.teamA).batters,
      balls: cycleBalls,
      isLive: match.currentInnings === 1 && match.status === "live",
      isComplete:
        match.currentInnings === 2 ||
        match.status === "innings_break" ||
        match.status === "completed",
      activeStriker: match.currentInnings === 1 ? match.striker : null,
      activeNonStriker: match.currentInnings === 1 ? match.nonStriker : null,
      activeBowler: match.currentInnings === 1 ? match.bowler : null,
    });

    const inn2Scorecard = buildInningsScorecard({
      innings: 2,
      team: match.teamB,
      teamShort: match.teamBShort,
      bowlingTeam: match.teamA,
      playingXI: getTeamLineup(match.teamB).batters,
      balls: cycleBalls,
      isLive: match.currentInnings === 2 && match.status === "live",
      isComplete: match.status === "completed",
      activeStriker: match.currentInnings === 2 ? match.striker : null,
      activeNonStriker: match.currentInnings === 2 ? match.nonStriker : null,
      activeBowler: match.currentInnings === 2 ? match.bowler : null,
    });

    res.json({
      match: toMatchDTO(match),
      scorecard: facts
        ? {
            batting: facts.battingScorecard,
            bowling: facts.bowlingFigures,
            overByOver: facts.overByOver,
            fallOfWickets: facts.fallOfWickets,
            extras: facts.extras,
            inningsScorecards: [inn1Scorecard, inn2Scorecard],
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get("/matches/:id/balls", async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    const rawSince = req.query.since;
    const parsedSince =
      typeof rawSince === "string" && rawSince.trim() !== ""
        ? Number.parseInt(rawSince, 10)
        : 0;
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;

    const rawLimit = req.query.limit;
    const parsedLimit =
      typeof rawLimit === "string" && rawLimit.trim() !== ""
        ? Number.parseInt(rawLimit, 10)
        : 500;
    const limit = Math.max(1, Math.min(2000, Number.isFinite(parsedLimit) ? parsedLimit : 500));

    const rawCycle = req.query.cycle;
    const parsedCycle =
      typeof rawCycle === "string" && rawCycle.trim() !== ""
        ? Number.parseInt(rawCycle, 10)
        : NaN;
    const cycleFilter =
      Number.isFinite(parsedCycle) && parsedCycle >= 1 ? { cycleNumber: parsedCycle } : {};

    const balls = await prisma.ball.findMany({
      where: {
        matchId,
        ...cycleFilter,
        seq: { gt: since },
      },
      orderBy: { seq: "asc" },
      take: limit,
    });

    res.json({
      matchId,
      since,
      lastSeq: match.lastSeq,
      balls: balls.map((b) =>
        toBallEventDTO(b, {
          target: b.innings === 2 ? match.targetRuns : null,
          maxOvers: match.oversPerInnings,
        })
      ),
    });
  } catch (err) {
    next(err);
  }
});
