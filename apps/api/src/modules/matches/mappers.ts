import type { Ball, Match } from "@prisma/client";
import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatBallOverLabel,
  formatOvers,
  type BallEventDTO,
  type InningsSummaryDTO,
  type MatchDTO,
} from "@krikbuzz/shared";

export function toMatchDTO(match: Match): MatchDTO {
  const runRate = calculateRunRate(match.runs, match.legalBalls);
  const requiredRunRate = calculateRequiredRunRate(
    match.targetRuns,
    match.runs,
    match.legalBalls,
    match.oversPerInnings
  );

  const firstInnings = match.firstInningsJson as MatchDTO["firstInningsScore"] | null;
  const summaries = Array.isArray(match.inningsSummaries)
    ? (match.inningsSummaries as unknown as InningsSummaryDTO[])
    : [];

  return {
    id: match.id,
    title: match.title,
    teamA: match.teamA,
    teamB: match.teamB,
    teamAShort: match.teamAShort,
    teamBShort: match.teamBShort,
    oversPerInnings: match.oversPerInnings,
    status: match.status,
    currentInnings: match.currentInnings,
    cycleNumber: match.cycleNumber,
    lastSeq: match.lastSeq,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    tossInfo: match.tossInfo,
    runs: match.runs,
    wickets: match.wickets,
    legalBalls: match.legalBalls,
    overs: formatOvers(match.legalBalls),
    runRate,
    targetRuns: match.targetRuns,
    requiredRunRate,
    firstInningsScore: firstInnings,
    statusText: match.statusText,
    striker: match.striker,
    nonStriker: match.nonStriker,
    bowler: match.bowler,
    inningsSummaries: summaries,
    updatedAt: match.updatedAt.toISOString(),
  };
}

export function toBallEventDTO(
  ball: Ball,
  options?: {
    target?: number | null;
    maxOvers?: number;
    isOverComplete?: boolean;
    isInningsComplete?: boolean;
    isMatchComplete?: boolean;
  }
): BallEventDTO {
  const maxOvers = options?.maxOvers ?? 5;
  const target = options?.target ?? null;
  const requiredRunRate = calculateRequiredRunRate(
    target,
    ball.scoreRuns,
    ball.scoreLegalBalls,
    maxOvers
  );

  return {
    type: "ball",
    id: ball.id,
    matchId: ball.matchId,
    cycleNumber: ball.cycleNumber,
    seq: ball.seq,
    innings: ball.innings,
    over: ball.overNumber, // Strictly 1-based
    ballInOver: ball.ballInOver,
    overLabel: formatBallOverLabel(ball.overNumber, ball.ballInOver),
    isLegal: ball.isLegal,
    runsBatter: ball.runsBatter,
    runsExtras: ball.runsExtras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    striker: ball.striker,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    score: {
      runs: ball.scoreRuns,
      wickets: ball.scoreWickets,
      legalBalls: ball.scoreLegalBalls,
      overs: formatOvers(ball.scoreLegalBalls),
      runRate: ball.runRate,
      target,
      requiredRunRate,
    },
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    commentary: ball.commentary,
    isOverComplete:
      options?.isOverComplete ?? (ball.isLegal && ball.scoreLegalBalls % 6 === 0),
    isInningsComplete: options?.isInningsComplete ?? false,
    isMatchComplete: options?.isMatchComplete ?? false,
    serverTs: Date.now(),
    createdAt: ball.createdAt.toISOString(),
  };
}
