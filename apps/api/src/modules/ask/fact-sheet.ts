import {
  calculateRequiredRunRate,
  calculateRunRate,
  formatBallOverLabel,
  formatOvers,
} from "@krikbuzz/shared";
import { prisma } from "../../db/prisma.js";

export interface BatterStats {
  name: string;
  team: string;
  innings: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  status: string;
}

export interface BowlerStats {
  name: string;
  team: string;
  innings: number;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface OverSummary {
  innings: number;
  battingTeam: string;
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  balls: string[];
}

export interface FallOfWicket {
  innings: number;
  batter: string;
  dismissal: string;
  score: string;
  overLabel: string;
}

export interface MatchFactSheet {
  match: {
    id: string;
    title: string;
    teamA: string;
    teamB: string;
    status: string;
    statusText: string;
    tossInfo: string;
    oversPerInnings: number;
    currentInnings: number;
    cycleNumber: number;
    battingTeam: string;
    bowlingTeam: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    targetRuns: number | null;
    requiredRunRate: number | null;
    striker: string | null;
    nonStriker: string | null;
    bowler: string | null;
  };
  totalBallsRecorded: number;
  topScorer: BatterStats | null;
  bestBowler: BowlerStats | null;
  battingScorecard: BatterStats[];
  bowlingFigures: BowlerStats[];
  overByOver: OverSummary[];
  fallOfWickets: FallOfWicket[];
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  recentBalls: Array<{
    seq: number;
    overLabel: string;
    batter: string;
    bowler: string;
    runs: number;
    extraType: string;
    isWicket: boolean;
  }>;
}

function ballShortCode(b: {
  isWicket: boolean;
  extraType: string;
  totalRuns: number;
  runsBatter: number;
}): string {
  if (b.isWicket) return "W";
  if (b.extraType === "wide") return b.totalRuns > 1 ? `${b.totalRuns}Wd` : "Wd";
  if (b.extraType === "noball") return b.totalRuns > 1 ? `${b.totalRuns}Nb` : "Nb";
  if (b.extraType === "bye") return `${b.totalRuns}B`;
  if (b.extraType === "legbye") return `${b.totalRuns}Lb`;
  return String(b.runsBatter);
}

/**
 * Builds a strictly verified MatchFactSheet directly from PostgreSQL deliveries.
 * Used as the sole grounding context for "Ask the Match" and innings summaries.
 */
export async function buildMatchFactSheet(
  matchId: string,
  inningsFilter?: number
): Promise<MatchFactSheet | null> {
  const match = await prisma.match.findUnique({ where: { id: matchId } });
  if (!match) return null;

  const balls = await prisma.ball.findMany({
    where: {
      matchId,
      cycleNumber: match.cycleNumber,
      ...(inningsFilter ? { innings: inningsFilter } : {}),
    },
    orderBy: { seq: "asc" },
  });

  const batterMap = new Map<string, BatterStats>();
  const bowlerMap = new Map<string, BowlerStats>();
  const overMap = new Map<string, OverSummary>();
  const fallOfWickets: FallOfWicket[] = [];
  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  for (const b of balls) {
    // Batting stats
    const batKey = `${b.innings}:${b.battingTeam}:${b.striker}`;
    let bat = batterMap.get(batKey);
    if (!bat) {
      bat = {
        name: b.striker,
        team: b.battingTeam,
        innings: b.innings,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        status: "not out",
      };
      batterMap.set(batKey, bat);
    }
    if (b.extraType !== "wide") {
      bat.balls += 1;
    }
    bat.runs += b.runsBatter;
    if (b.runsBatter === 4) bat.fours += 1;
    if (b.runsBatter === 6) bat.sixes += 1;
    bat.strikeRate = bat.balls > 0 ? Number(((bat.runs / bat.balls) * 100).toFixed(1)) : 0;

    // Non-striker presence (so they appear if they faced 0 balls before run out / current)
    const nonKey = `${b.innings}:${b.battingTeam}:${b.nonStriker}`;
    if (!batterMap.has(nonKey)) {
      batterMap.set(nonKey, {
        name: b.nonStriker,
        team: b.battingTeam,
        innings: b.innings,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        status: "not out",
      });
    }

    // Bowling stats
    const bowlKey = `${b.innings}:${b.bowlingTeam}:${b.bowler}`;
    let bowl = bowlerMap.get(bowlKey);
    if (!bowl) {
      bowl = {
        name: b.bowler,
        team: b.bowlingTeam,
        innings: b.innings,
        legalBalls: 0,
        overs: "0.0",
        runs: 0,
        wickets: 0,
        economy: 0,
      };
      bowlerMap.set(bowlKey, bowl);
    }
    if (b.isLegal) {
      bowl.legalBalls += 1;
    }
    if (b.extraType !== "bye" && b.extraType !== "legbye") {
      bowl.runs += b.totalRuns;
    }
    bowl.overs = formatOvers(bowl.legalBalls);
    bowl.economy = calculateRunRate(bowl.runs, bowl.legalBalls);

    // Wickets & dismissal
    if (b.isWicket) {
      const dismissed = b.dismissedBatter || b.striker;
      const dismissal = (b.wicketType || "out").replace("_", " ");
      const disKey = `${b.innings}:${b.battingTeam}:${dismissed}`;
      const disBat = batterMap.get(disKey);
      if (disBat) {
        disBat.status = `${dismissal} (b ${b.bowler})`;
      }
      if (b.wicketType !== "run_out") {
        bowl.wickets += 1;
      }
      fallOfWickets.push({
        innings: b.innings,
        batter: dismissed,
        dismissal,
        score: `${b.scoreRuns}/${b.scoreWickets}`,
        overLabel: formatBallOverLabel(b.overNumber, b.ballInOver),
      });
    }

    // Extras
    extras.total += b.runsExtras;
    if (b.extraType === "wide") extras.wides += b.runsExtras;
    if (b.extraType === "noball") extras.noBalls += b.runsExtras;
    if (b.extraType === "bye") extras.byes += b.runsExtras;
    if (b.extraType === "legbye") extras.legByes += b.runsExtras;

    // Over by over (strictly 1-based overNumber)
    const ovKey = `${b.innings}:${b.overNumber}`;
    let ov = overMap.get(ovKey);
    if (!ov) {
      ov = {
        innings: b.innings,
        battingTeam: b.battingTeam,
        over: b.overNumber,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        balls: [],
      };
      overMap.set(ovKey, ov);
    }
    ov.runs += b.totalRuns;
    if (b.isWicket) ov.wickets += 1;
    if (b.isLegal) ov.legalBalls += 1;
    ov.balls.push(ballShortCode(b));
  }

  // Preserve STRICT first-appearance batting order (never re-sort battingScorecard!)
  const battingScorecard = Array.from(batterMap.values());
  const topScorerSorted = [...battingScorecard].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  );
  const bowlingFigures = Array.from(bowlerMap.values()).sort(
    (a, b) => b.wickets - a.wickets || a.economy - b.economy || a.runs - b.runs
  );
  const overByOver = Array.from(overMap.values()).sort(
    (a, b) => a.innings - b.innings || a.over - b.over
  );

  const runRate = calculateRunRate(match.runs, match.legalBalls);
  const requiredRunRate = calculateRequiredRunRate(
    match.targetRuns,
    match.runs,
    match.legalBalls,
    match.oversPerInnings
  );

  const recentBalls = balls.slice(-6).map((b) => ({
    seq: b.seq,
    overLabel: formatBallOverLabel(b.overNumber, b.ballInOver),
    batter: b.striker,
    bowler: b.bowler,
    runs: b.totalRuns,
    extraType: b.extraType,
    isWicket: b.isWicket,
  }));

  return {
    match: {
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      statusText: match.statusText,
      tossInfo: match.tossInfo,
      oversPerInnings: match.oversPerInnings,
      currentInnings: match.currentInnings,
      cycleNumber: match.cycleNumber,
      battingTeam: match.battingTeam,
      bowlingTeam: match.bowlingTeam,
      runs: match.runs,
      wickets: match.wickets,
      overs: formatOvers(match.legalBalls),
      runRate,
      targetRuns: match.targetRuns,
      requiredRunRate,
      striker: match.striker,
      nonStriker: match.nonStriker,
      bowler: match.bowler,
    },
    totalBallsRecorded: balls.length,
    topScorer: topScorerSorted[0] ?? null,
    bestBowler: bowlingFigures[0] ?? null,
    battingScorecard,
    bowlingFigures,
    overByOver,
    fallOfWickets,
    extras,
    recentBalls,
  };
}
