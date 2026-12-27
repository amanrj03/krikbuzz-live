import type { Prisma } from "@prisma/client";
import {
  calculateRunRate,
  formatOvers,
  getNextOverNumber,
  getTeamLineup,
  type BallEventDTO,
  type CommentaryEventDTO,
  type ExtraType,
  type InningsSummaryDTO,
  type InningsSummaryEventDTO,
  type MatchResetEventDTO,
  type WicketType,
} from "@krikbuzz/shared";
import { config } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { acquireOrRenewLeaderLock, publishMatchEvent } from "../../db/redis.js";
import { generateBallCommentary, generateInningsSummary } from "../ai/ai.service.js";
import { buildMatchFactSheet } from "../ask/fact-sheet.js";
import { toBallEventDTO } from "../matches/mappers.js";
import { scoreCompletedOver } from "../predictions/predictions.service.js";

export interface InternalSimState {
  battingOrderIdx: number;
  bowlerIdx: number;
  striker: string;
  nonStriker: string;
  bowler: string;
  currentOverBallCount: number; // legal balls bowled in the current over (0..5)
  paused: boolean;
  pauseTicksRemaining: number;
}

export type ForcedDelivery = "wicket" | "six" | "four" | "wide" | "noball";

interface DeliveryOutcome {
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType;
  isLegal: boolean;
  isWicket: boolean;
  wicketType: WicketType | null;
}

function getLineup(team: string) {
  return getTeamLineup(team);
}

function createInitialSimState(battingTeam: string, bowlingTeam: string): InternalSimState {
  const bat = getLineup(battingTeam).batters;
  const bowl = getLineup(bowlingTeam).bowlers;
  return {
    battingOrderIdx: 2,
    bowlerIdx: 0,
    striker: bat[0],
    nonStriker: bat[1],
    bowler: bowl[0],
    currentOverBallCount: 0,
    paused: false,
    pauseTicksRemaining: 0,
  };
}

function parseSimState(
  raw: Prisma.JsonValue | null,
  battingTeam: string,
  bowlingTeam: string
): InternalSimState {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.striker === "string" && typeof obj.nonStriker === "string" && typeof obj.bowler === "string") {
      return {
        battingOrderIdx: typeof obj.battingOrderIdx === "number" ? obj.battingOrderIdx : 2,
        bowlerIdx: typeof obj.bowlerIdx === "number" ? obj.bowlerIdx : 0,
        striker: obj.striker,
        nonStriker: obj.nonStriker,
        bowler: obj.bowler,
        currentOverBallCount:
          typeof obj.currentOverBallCount === "number" ? obj.currentOverBallCount : 0,
        paused: Boolean(obj.paused),
        pauseTicksRemaining:
          typeof obj.pauseTicksRemaining === "number" ? obj.pauseTicksRemaining : 0,
      };
    }
  }
  return createInitialSimState(battingTeam, bowlingTeam);
}

function pickDeliveryOutcome(forced?: ForcedDelivery): DeliveryOutcome {
  if (forced === "wicket") {
    const types: WicketType[] = ["bowled", "caught", "lbw", "stumped"];
    return {
      runsBatter: 0,
      runsExtras: 0,
      extraType: "none",
      isLegal: true,
      isWicket: true,
      wicketType: types[Math.floor(Math.random() * types.length)],
    };
  }
  if (forced === "six") {
    return { runsBatter: 6, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  }
  if (forced === "four") {
    return { runsBatter: 4, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  }
  if (forced === "wide") {
    return { runsBatter: 0, runsExtras: 1, extraType: "wide", isLegal: false, isWicket: false, wicketType: null };
  }
  if (forced === "noball") {
    return { runsBatter: 1, runsExtras: 1, extraType: "noball", isLegal: false, isWicket: false, wicketType: null };
  }

  // Realistic high-action T5/T20 probability distribution
  const r = Math.random();
  if (r < 0.19) return { runsBatter: 0, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.48) return { runsBatter: 1, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.61) return { runsBatter: 2, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.76) return { runsBatter: 4, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.85) return { runsBatter: 6, runsExtras: 0, extraType: "none", isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.91) {
    const types: WicketType[] = ["bowled", "caught", "lbw", "run_out", "stumped"];
    return {
      runsBatter: 0,
      runsExtras: 0,
      extraType: "none",
      isLegal: true,
      isWicket: true,
      wicketType: types[Math.floor(Math.random() * types.length)],
    };
  }
  if (r < 0.95) return { runsBatter: 0, runsExtras: 1, extraType: "wide", isLegal: false, isWicket: false, wicketType: null };
  if (r < 0.98) {
    const batOffNoBall = Math.random() < 0.4 ? 4 : Math.random() < 0.6 ? 1 : 0;
    return { runsBatter: batOffNoBall, runsExtras: 1, extraType: "noball", isLegal: false, isWicket: false, wicketType: null };
  }
  return {
    runsBatter: 0,
    runsExtras: Math.random() < 0.5 ? 1 : 2,
    extraType: Math.random() < 0.5 ? "bye" : "legbye",
    isLegal: true,
    isWicket: false,
    wicketType: null,
  };
}

/**
 * Fires async AI commentary generation AFTER the ball is already persisted and broadcast.
 * Never blocks the <1s live score feed.
 */
function scheduleAsyncCommentary(ballEvent: BallEventDTO): void {
  void (async () => {
    try {
      const { commentary, provider } = await generateBallCommentary(ballEvent);
      await prisma.ball.update({
        where: { id: ballEvent.id },
        data: { commentary },
      });
      const event: CommentaryEventDTO = {
        type: "commentary",
        matchId: ballEvent.matchId,
        seq: ballEvent.seq,
        commentary,
        provider,
        serverTs: Date.now(),
      };
      await publishMatchEvent(ballEvent.matchId, event);
    } catch (err) {
      console.warn("[ai:commentary] async update skipped:", (err as Error).message);
    }
  })();
}

/**
 * Fires async G2 AI innings summary generation when an innings concludes.
 */
function scheduleInningsSummary(params: {
  matchId: string;
  cycleNumber: number;
  innings: number;
  team: string;
  runs: number;
  wickets: number;
  legalBalls: number;
}): void {
  void (async () => {
    try {
      const facts = await buildMatchFactSheet(params.matchId, params.innings);
      const fours = facts ? facts.battingScorecard.reduce((s, b) => s + b.fours, 0) : 0;
      const sixes = facts ? facts.battingScorecard.reduce((s, b) => s + b.sixes, 0) : 0;
      const summary: InningsSummaryDTO = await generateInningsSummary({
        innings: params.innings,
        team: params.team,
        runs: params.runs,
        wickets: params.wickets,
        overs: formatOvers(params.legalBalls),
        runRate: calculateRunRate(params.runs, params.legalBalls),
        topBatter: facts?.topScorer
          ? {
              name: facts.topScorer.name,
              runs: facts.topScorer.runs,
              balls: facts.topScorer.balls,
            }
          : null,
        bestBowler: facts?.bestBowler
          ? {
              name: facts.bestBowler.name,
              wickets: facts.bestBowler.wickets,
              runs: facts.bestBowler.runs,
              overs: facts.bestBowler.overs,
            }
          : null,
        fours,
        sixes,
        extras: facts?.extras.total ?? 0,
      });

      const match = await prisma.match.findUnique({ where: { id: params.matchId } });
      if (match && match.cycleNumber === params.cycleNumber) {
        const existing = Array.isArray(match.inningsSummaries)
          ? (match.inningsSummaries as unknown as InningsSummaryDTO[])
          : [];
        const updated = [...existing.filter((s) => s.innings !== params.innings), summary];
        await prisma.match.update({
          where: { id: params.matchId },
          data: { inningsSummaries: updated as unknown as Prisma.InputJsonValue },
        });
      }

      const event: InningsSummaryEventDTO = {
        type: "innings_summary",
        matchId: params.matchId,
        cycleNumber: params.cycleNumber,
        summary,
        serverTs: Date.now(),
      };
      await publishMatchEvent(params.matchId, event);
    } catch (err) {
      console.warn("[ai:summary] failed:", (err as Error).message);
    }
  })();
}

/**
 * Starts a fresh match cycle for `matchId` while keeping `lastSeq` strictly monotonic forever.
 */
export async function resetMatchCycle(matchId: string): Promise<MatchResetEventDTO> {
  const match = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
  const nextCycle = match.cycleNumber + 1;
  const freshSim = createInitialSimState(match.teamA, match.teamB);

  const updated = await prisma.match.update({
    where: { id: matchId },
    data: {
      cycleNumber: nextCycle,
      status: "live",
      currentInnings: 1,
      battingTeam: match.teamA,
      bowlingTeam: match.teamB,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      targetRuns: null,
      firstInningsJson: undefined,
      statusText: `Cycle #${nextCycle} · 1st Innings underway`,
      striker: freshSim.striker,
      nonStriker: freshSim.nonStriker,
      bowler: freshSim.bowler,
      simulatorState: freshSim as unknown as Prisma.InputJsonValue,
      inningsSummaries: [],
    },
  });

  const event: MatchResetEventDTO = {
    type: "match_reset",
    matchId,
    cycleNumber: updated.cycleNumber,
    lastSeq: updated.lastSeq,
    statusText: updated.statusText,
    serverTs: Date.now(),
  };
  await publishMatchEvent(matchId, event);
  return event;
}

export async function setSimulatorPaused(matchId: string, paused: boolean): Promise<void> {
  const match = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
  const state = parseSimState(match.simulatorState, match.battingTeam, match.bowlingTeam);
  state.paused = paused;
  await prisma.match.update({
    where: { id: matchId },
    data: { simulatorState: state as unknown as Prisma.InputJsonValue },
  });
}

// Per-process guard against overlapping ball generation ticks
const activeMatchLocks = new Set<string>();

/**
 * Generates, atomically persists (with monotonic `seq`), publishes via Redis Pub/Sub,
 * triggers prediction scoring (if over finished), and schedules async AI commentary & summary.
 */
export async function simulateNextBall(
  matchId: string,
  options?: { forced?: ForcedDelivery; ignorePaused?: boolean }
): Promise<BallEventDTO | null> {
  if (activeMatchLocks.has(matchId)) return null;
  activeMatchLocks.add(matchId);

  try {
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) return null;

    const simState = parseSimState(match.simulatorState, match.battingTeam, match.bowlingTeam);

    if (simState.paused && !options?.ignorePaused) {
      return null;
    }

    // Handle brief innings-break or match-completed transition without wasting extra ticks (>3s gap)
    let workingMatch = match;
    let workingState = simState;

    if (match.status === "innings_break") {
      const secondSim = createInitialSimState(match.teamB, match.teamA);
      workingMatch = await prisma.match.update({
        where: { id: matchId },
        data: {
          status: "live",
          currentInnings: 2,
          battingTeam: match.teamB,
          bowlingTeam: match.teamA,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          statusText: `${match.teamB} need ${match.targetRuns} runs to win`,
          striker: secondSim.striker,
          nonStriker: secondSim.nonStriker,
          bowler: secondSim.bowler,
          simulatorState: secondSim as unknown as Prisma.InputJsonValue,
        },
      });
      workingState = secondSim;
    } else if (match.status === "completed") {
      await resetMatchCycle(matchId);
      if (options?.ignorePaused) {
        return null;
      }
      workingMatch = await prisma.match.findUniqueOrThrow({ where: { id: matchId } });
      workingState = parseSimState(workingMatch.simulatorState, workingMatch.battingTeam, workingMatch.bowlingTeam);
    }

    // Determine outcome & strictly 1-based over number
    const outcome = pickDeliveryOutcome(options?.forced);
    const totalRuns = outcome.runsBatter + outcome.runsExtras;
    const currentInnings = workingMatch.currentInnings;
    const overNumber = getNextOverNumber(workingMatch.legalBalls); // Strictly 1-based (1..oversPerInnings)
    const nextLegalBalls = workingMatch.legalBalls + (outcome.isLegal ? 1 : 0);
    const ballInOver = outcome.isLegal
      ? ((workingMatch.legalBalls % 6) + 1)
      : (workingMatch.legalBalls % 6);
    const nextRuns = workingMatch.runs + totalRuns;
    const nextWickets = workingMatch.wickets + (outcome.isWicket ? 1 : 0);
    const nextRunRate = calculateRunRate(nextRuns, nextLegalBalls);

    const strikerAtDelivery = workingState.striker;
    const nonStrikerAtDelivery = workingState.nonStriker;
    const bowlerAtDelivery = workingState.bowler;
    const dismissedBatter = outcome.isWicket ? strikerAtDelivery : null;

    const isOverComplete = outcome.isLegal && nextLegalBalls % 6 === 0;
    const maxLegalBalls = workingMatch.oversPerInnings * 6;
    const targetReached =
      currentInnings === 2 &&
      workingMatch.targetRuns !== null &&
      nextRuns >= workingMatch.targetRuns;
    const isAllOut = nextWickets >= 10;
    const isMaxOversReached = nextLegalBalls >= maxLegalBalls;
    const isInningsComplete = targetReached || isAllOut || isMaxOversReached;
    const isMatchComplete = currentInnings === 2 && isInningsComplete;

    // Advance striker / non-striker / bowler for the *next* delivery
    const batLineup = getLineup(workingMatch.battingTeam).batters;
    const bowlLineup = getLineup(workingMatch.bowlingTeam).bowlers;
    let nextStriker = strikerAtDelivery;
    let nextNonStriker = nonStrikerAtDelivery;
    let nextBattingOrderIdx = workingState.battingOrderIdx;
    let nextBowlerIdx = workingState.bowlerIdx;
    let nextBowler = bowlerAtDelivery;

    if (outcome.isWicket && !isInningsComplete) {
      nextStriker = batLineup[nextBattingOrderIdx] ?? `Batter ${nextBattingOrderIdx + 1}`;
      nextBattingOrderIdx += 1;
    } else if (
      (outcome.extraType === "none" || outcome.extraType === "noball") &&
      outcome.runsBatter % 2 === 1
    ) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    } else if (
      (outcome.extraType === "bye" || outcome.extraType === "legbye") &&
      outcome.runsExtras % 2 === 1
    ) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }

    if (isOverComplete && !isInningsComplete) {
      // Rotate strike and bring on next bowler at end of over
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
      nextBowlerIdx = (nextBowlerIdx + 1) % bowlLineup.length;
      nextBowler = bowlLineup[nextBowlerIdx];
    }

    const nextSimState: InternalSimState = {
      battingOrderIdx: nextBattingOrderIdx,
      bowlerIdx: nextBowlerIdx,
      striker: nextStriker,
      nonStriker: nextNonStriker,
      bowler: nextBowler,
      currentOverBallCount: isOverComplete ? 0 : nextLegalBalls % 6,
      paused: workingState.paused,
      // Immediately advance on next 2.5s tick so demo continuously emits >= 1 ball every 3s
      pauseTicksRemaining: 0,
    };

    // Determine updated match status fields
    let nextStatus = workingMatch.status;
    let nextTarget = workingMatch.targetRuns;
    let nextFirstInningsJson = workingMatch.firstInningsJson;
    let nextStatusText = `${currentInnings === 1 ? "1st" : "2nd"} Innings · Live`;

    if (currentInnings === 1 && isInningsComplete) {
      nextStatus = "innings_break";
      nextTarget = nextRuns + 1;
      nextFirstInningsJson = {
        team: workingMatch.battingTeam,
        runs: nextRuns,
        wickets: nextWickets,
        overs: formatOvers(nextLegalBalls),
        runRate: nextRunRate,
      };
      nextStatusText = `Innings Break · ${workingMatch.teamB} need ${nextTarget} runs to win`;
    } else if (isMatchComplete) {
      nextStatus = "completed";
      if (targetReached) {
        nextStatusText = `${workingMatch.battingTeam} won by ${10 - nextWickets} wicket${10 - nextWickets === 1 ? "" : "s"}`;
      } else if (workingMatch.targetRuns !== null && nextRuns === workingMatch.targetRuns - 1) {
        nextStatusText = "Match tied! Next demo cycle starting soon";
      } else {
        const margin = (workingMatch.targetRuns ?? nextRuns + 1) - 1 - nextRuns;
        nextStatusText = `${workingMatch.bowlingTeam} won by ${margin} run${margin === 1 ? "" : "s"}`;
      }
    } else if (currentInnings === 2 && workingMatch.targetRuns !== null) {
      const runsNeeded = workingMatch.targetRuns - nextRuns;
      const ballsLeft = Math.max(0, maxLegalBalls - nextLegalBalls);
      nextStatusText = `${workingMatch.battingTeam} need ${runsNeeded} off ${ballsLeft} ball${ballsLeft === 1 ? "" : "s"}`;
    }

    // Atomic PostgreSQL transaction: increment lastSeq monotonically & insert Ball
    const { createdBall } = await prisma.$transaction(async (tx) => {
      const incremented = await tx.match.update({
        where: { id: matchId },
        data: {
          lastSeq: { increment: 1 },
          runs: nextRuns,
          wickets: nextWickets,
          legalBalls: nextLegalBalls,
          status: nextStatus,
          targetRuns: nextTarget,
          firstInningsJson: nextFirstInningsJson ?? undefined,
          statusText: nextStatusText,
          striker: nextStriker,
          nonStriker: nextNonStriker,
          bowler: nextBowler,
          simulatorState: nextSimState as unknown as Prisma.InputJsonValue,
        },
        select: { lastSeq: true },
      });

      const ball = await tx.ball.create({
        data: {
          matchId,
          cycleNumber: workingMatch.cycleNumber,
          seq: incremented.lastSeq,
          innings: currentInnings,
          overNumber,
          ballInOver: Math.max(1, ballInOver),
          isLegal: outcome.isLegal,
          runsBatter: outcome.runsBatter,
          runsExtras: outcome.runsExtras,
          extraType: outcome.extraType,
          totalRuns,
          isWicket: outcome.isWicket,
          wicketType: outcome.wicketType,
          dismissedBatter,
          striker: strikerAtDelivery,
          nonStriker: nonStrikerAtDelivery,
          bowler: bowlerAtDelivery,
          battingTeam: workingMatch.battingTeam,
          bowlingTeam: workingMatch.bowlingTeam,
          scoreRuns: nextRuns,
          scoreWickets: nextWickets,
          scoreLegalBalls: nextLegalBalls,
          runRate: nextRunRate,
        },
      });

      return { createdBall: ball };
    });

    const ballEvent = toBallEventDTO(createdBall, {
      target: currentInnings === 2 ? workingMatch.targetRuns : null,
      maxOvers: workingMatch.oversPerInnings,
      isOverComplete,
      isInningsComplete,
      isMatchComplete,
    });

    // Publish immediately so every client sees the score update in < 1s
    await publishMatchEvent(matchId, ballEvent);

    // Score predictions when the over finishes (or innings ends early mid-over)
    if (isOverComplete || isInningsComplete) {
      void scoreCompletedOver({
        matchId,
        cycleNumber: workingMatch.cycleNumber,
        innings: currentInnings,
        overNumber,
      }).catch((err) => {
        console.warn("[predictions] scoring failed:", (err as Error).message);
      });
    }

    // Async non-blocking commentary
    scheduleAsyncCommentary(ballEvent);

    // Async G2 3-highlight innings summary when an innings ends
    if (isInningsComplete) {
      scheduleInningsSummary({
        matchId,
        cycleNumber: workingMatch.cycleNumber,
        innings: currentInnings,
        team: workingMatch.battingTeam,
        runs: nextRuns,
        wickets: nextWickets,
        legalBalls: nextLegalBalls,
      });
    }

    return ballEvent;
  } finally {
    activeMatchLocks.delete(matchId);
  }
}

let simulatorTimer: NodeJS.Timeout | null = null;

/**
 * Starts the always-live `demo` ball simulator loop.
 * Uses a Redis distributed leader lock so only 1 API instance drives `demo` when scaled out (G1).
 */
export function startDemoSimulator(): void {
  if (!config.simulatorEnabled || simulatorTimer) return;

  const intervalMs = config.simulatorIntervalMs;
  const lockTtlMs = Math.max(8000, intervalMs * 4);

  console.log(
    `[simulator] armed for match "demo" (${intervalMs}ms interval, instance ${config.instanceId})`
  );

  simulatorTimer = setInterval(() => {
    void (async () => {
      const isLeader = await acquireOrRenewLeaderLock("lock:simulator:demo", lockTtlMs);
      if (!isLeader) return;
      await simulateNextBall("demo");
    })().catch((err) => {
      console.error("[simulator] tick error:", (err as Error).message);
    });
  }, intervalMs);
}

export function stopDemoSimulator(): void {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}
