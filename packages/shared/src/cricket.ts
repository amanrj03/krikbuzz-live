import type {
  ExtraType,
  FallOfWicketDTO,
  InningsScorecardDTO,
  PartnershipDTO,
  PredictionBucket,
  ScorecardBatterDTO,
  ScorecardBowlerDTO,
  WicketType,
} from "./types.js";

/**
 * Formats total legal deliveries into standard cricket over notation (e.g., 14 -> "2.2").
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const balls = safeBalls % 6;
  return `${completedOvers}.${balls}`;
}

/**
 * Computes exact run rate rounded to 2 decimals. Returns 0 when no legal balls have been bowled.
 */
export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs / legalBalls) * 6).toFixed(2));
}

/**
 * Computes required run rate for the chasing side. Returns null when there is no target or no balls left.
 */
export function calculateRequiredRunRate(
  target: number | null,
  currentRuns: number,
  legalBallsBowled: number,
  maxOvers: number
): number | null {
  if (target === null) return null;
  const runsRemaining = target - currentRuns;
  if (runsRemaining <= 0) return 0;
  const totalBalls = maxOvers * 6;
  const ballsRemaining = totalBalls - legalBallsBowled;
  if (ballsRemaining <= 0) return null;
  return Number(((runsRemaining / ballsRemaining) * 6).toFixed(2));
}

/**
 * Returns the strictly 1-based over number for the *next* delivery given legal balls bowled so far.
 * Example: 0..5 legal balls -> over 1; 6..11 legal balls -> over 2.
 */
export function getNextOverNumber(legalBallsBowled: number): number {
  return Math.floor(Math.max(0, legalBallsBowled) / 6) + 1;
}

/**
 * Formats the display label of a specific delivery inside its 1-based over.
 */
export function formatBallOverLabel(overOneBased: number, ballInOver: number): string {
  const completedOvers = Math.max(0, overOneBased - 1);
  return `${completedOvers}.${Math.max(0, ballInOver)}`;
}

/**
 * Maps total runs conceded in an over to the contract prediction bucket.
 */
export function bucketForOverRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

const BUCKET_ORDER: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

/**
 * Scores a prediction against the actual over runs:
 * - Exact bucket: 10 points
 * - Adjacent bucket: 3 points
 * - Opposite bucket: 0 points
 */
export function scorePrediction(
  predicted: PredictionBucket,
  actualRuns: number
): { actualBucket: PredictionBucket; points: number; isExact: boolean; isAdjacent: boolean } {
  const actualBucket = bucketForOverRuns(actualRuns);
  const diff = Math.abs(
    BUCKET_ORDER.indexOf(predicted) - BUCKET_ORDER.indexOf(actualBucket)
  );
  if (diff === 0) {
    return { actualBucket, points: 10, isExact: true, isAdjacent: false };
  }
  if (diff === 1) {
    return { actualBucket, points: 3, isExact: false, isAdjacent: true };
  }
  return { actualBucket, points: 0, isExact: false, isAdjacent: false };
}

/**
 * Replays and deduplicates buffered live balls against DB-fetched missed balls in strict seq order.
 */
export function mergeAndSortBySeq<T extends { seq: number }>(
  lastSentSeq: number,
  missedFromDb: T[],
  bufferedLive: T[]
): { ordered: T[]; nextLastSeq: number } {
  const map = new Map<number, T>();
  for (const item of missedFromDb) {
    if (item.seq > lastSentSeq) {
      map.set(item.seq, item);
    }
  }
  for (const item of bufferedLive) {
    if (item.seq > lastSentSeq) {
      map.set(item.seq, item);
    }
  }
  const ordered = Array.from(map.values()).sort((a, b) => a.seq - b.seq);
  const nextLastSeq =
    ordered.length > 0 ? ordered[ordered.length - 1].seq : lastSentSeq;
  return { ordered, nextLastSeq };
}

export interface ScorecardBallInput {
  seq: number;
  innings: number;
  overNumber: number; // Strictly 1-based
  ballInOver: number;
  isLegal: boolean;
  runsBatter: number;
  runsExtras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType: WicketType | null;
  dismissedBatter: string | null;
  striker: string;
  nonStriker: string;
  bowler: string;
  scoreRuns: number;
  scoreWickets: number;
  scoreLegalBalls: number;
}

function formatDismissalText(wicketType: WicketType | null, bowler: string): string {
  switch (wicketType) {
    case "bowled":
      return `b ${bowler}`;
    case "caught":
      return `c (sub) b ${bowler}`;
    case "lbw":
      return `lbw b ${bowler}`;
    case "stumped":
      return `st wk b ${bowler}`;
    case "run_out":
      return "run out";
    default:
      return `out b ${bowler}`;
  }
}

/**
 * Builds a complete, broadcast-accurate innings scorecard from chronologically ordered balls.
 * Guarantees strict FIRST-APPEARANCE batting order — dismissed batters never shift rows.
 */
export function buildInningsScorecard(params: {
  innings: number;
  team: string;
  teamShort: string;
  bowlingTeam: string;
  playingXI: string[];
  balls: ScorecardBallInput[];
  isLive: boolean;
  isComplete: boolean;
  activeStriker?: string | null;
  activeNonStriker?: string | null;
  activeBowler?: string | null;
}): InningsScorecardDTO {
  const orderedBalls = [...params.balls]
    .filter((b) => b.innings === params.innings)
    .sort((a, b) => a.seq - b.seq);

  if (orderedBalls.length === 0) {
    return {
      innings: params.innings,
      team: params.team,
      teamShort: params.teamShort,
      bowlingTeam: params.bowlingTeam,
      hasStarted: false,
      isLive: params.isLive,
      isComplete: params.isComplete,
      playingXI: [...params.playingXI],
      batting: [],
      yetToBat: [...params.playingXI],
      extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      total: { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 },
      bowling: [],
      fallOfWickets: [],
      partnerships: [],
    };
  }

  // Strict insertion-order map: JavaScript Map preserves exact first-appearance order!
  const batterMap = new Map<string, ScorecardBatterDTO>();
  const ensureBatter = (name: string): ScorecardBatterDTO => {
    let entry = batterMap.get(name);
    if (!entry) {
      entry = {
        name,
        battingOrder: batterMap.size + 1,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        status: params.isLive && !params.isComplete ? "Batting" : "not out",
        isOut: false,
        isAtCrease: false,
      };
      batterMap.set(name, entry);
    }
    return entry;
  };

  const bowlerMap = new Map<string, ScorecardBowlerDTO>();
  const ensureBowler = (name: string): ScorecardBowlerDTO => {
    let entry = bowlerMap.get(name);
    if (!entry) {
      entry = {
        name,
        legalBalls: 0,
        overs: "0.0",
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        isActive: false,
      };
      bowlerMap.set(name, entry);
    }
    return entry;
  };

  // Track bowler overs for exact maiden calculation: key = `${overNumber}:${bowler}`
  const bowlerOverStats = new Map<string, { bowler: string; legalBalls: number; runsCharged: number }>();

  const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const fallOfWickets: FallOfWicketDTO[] = [];
  const partnerships: PartnershipDTO[] = [];

  // Initialize active partnership from ball 1
  const firstBall = orderedBalls[0];
  let currentStand: {
    batter1: string;
    batter2: string;
    b1Runs: number;
    b1Balls: number;
    b2Runs: number;
    b2Balls: number;
    totalRuns: number;
    totalBalls: number;
  } = {
    batter1: firstBall.striker,
    batter2: firstBall.nonStriker,
    b1Runs: 0,
    b1Balls: 0,
    b2Runs: 0,
    b2Balls: 0,
    totalRuns: 0,
    totalBalls: 0,
  };

  let wicketCounter = 0;

  for (const b of orderedBalls) {
    // Register striker then nonStriker on first appearance (locks exact batting order forever)
    const striker = ensureBatter(b.striker);
    ensureBatter(b.nonStriker);

    // If a new batter arrived after a wicket, start their fresh partnership pair
    const pair = new Set([currentStand.batter1, currentStand.batter2]);
    if (!pair.has(b.striker) || !pair.has(b.nonStriker)) {
      currentStand = {
        batter1: b.striker,
        batter2: b.nonStriker,
        b1Runs: 0,
        b1Balls: 0,
        b2Runs: 0,
        b2Balls: 0,
        totalRuns: 0,
        totalBalls: 0,
      };
    }

    // Batting updates (wides don't count as balls faced)
    if (b.extraType !== "wide") {
      striker.balls += 1;
      currentStand.totalBalls += 1;
      if (b.striker === currentStand.batter1) {
        currentStand.b1Balls += 1;
      } else {
        currentStand.b2Balls += 1;
      }
    }
    striker.runs += b.runsBatter;
    if (b.runsBatter === 4) striker.fours += 1;
    if (b.runsBatter === 6) striker.sixes += 1;
    striker.strikeRate =
      striker.balls > 0 ? Number(((striker.runs / striker.balls) * 100).toFixed(1)) : 0;

    // Partnership runs (total includes extras during stand; individual shares track bat runs)
    currentStand.totalRuns += b.totalRuns;
    if (b.striker === currentStand.batter1) {
      currentStand.b1Runs += b.runsBatter;
    } else {
      currentStand.b2Runs += b.runsBatter;
    }

    // Extras breakdown
    extras.total += b.runsExtras;
    if (b.extraType === "wide") extras.wides += b.runsExtras;
    if (b.extraType === "noball") extras.noBalls += b.runsExtras;
    if (b.extraType === "bye") extras.byes += b.runsExtras;
    if (b.extraType === "legbye") extras.legByes += b.runsExtras;

    // Bowling updates (byes & leg-byes are NOT charged to the bowler)
    const bowler = ensureBowler(b.bowler);
    const bowlerChargedRuns =
      b.extraType === "bye" || b.extraType === "legbye" ? 0 : b.totalRuns;
    if (b.isLegal) {
      bowler.legalBalls += 1;
    }
    bowler.runs += bowlerChargedRuns;

    const overKey = `${b.overNumber}:${b.bowler}`;
    let ovStat = bowlerOverStats.get(overKey);
    if (!ovStat) {
      ovStat = { bowler: b.bowler, legalBalls: 0, runsCharged: 0 };
      bowlerOverStats.set(overKey, ovStat);
    }
    if (b.isLegal) ovStat.legalBalls += 1;
    ovStat.runsCharged += bowlerChargedRuns;

    // Wicket handling
    if (b.isWicket) {
      wicketCounter += 1;
      const dismissedName = b.dismissedBatter || b.striker;
      const dismissed = ensureBatter(dismissedName);
      dismissed.isOut = true;
      dismissed.status = formatDismissalText(b.wicketType, b.bowler);

      if (b.wicketType !== "run_out") {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        batter: dismissedName,
        score: `${b.scoreRuns}-${b.scoreWickets}`,
        overs: formatBallOverLabel(b.overNumber, b.ballInOver),
        wicketNumber: wicketCounter,
      });

      // Close out current partnership stand
      partnerships.push({
        wicketNumber: wicketCounter,
        batter1: currentStand.batter1,
        batter1Runs: currentStand.b1Runs,
        batter1Balls: currentStand.b1Balls,
        batter1NotOut: currentStand.batter1 !== dismissedName,
        batter2: currentStand.batter2,
        batter2Runs: currentStand.b2Runs,
        batter2Balls: currentStand.b2Balls,
        batter2NotOut: currentStand.batter2 !== dismissedName,
        totalRuns: currentStand.totalRuns,
        totalBalls: currentStand.totalBalls,
        isUnbroken: false,
      });

      // Prepare blank stand until the next ball names the incoming batter
      const survivor =
        dismissedName === currentStand.batter1 ? currentStand.batter2 : currentStand.batter1;
      currentStand = {
        batter1: survivor,
        batter2: "",
        b1Runs: 0,
        b1Balls: 0,
        b2Runs: 0,
        b2Balls: 0,
        totalRuns: 0,
        totalBalls: 0,
      };
    }
  }

  // Finalize maidens and economy for each bowler
  for (const ovStat of bowlerOverStats.values()) {
    if (ovStat.legalBalls === 6 && ovStat.runsCharged === 0) {
      const b = bowlerMap.get(ovStat.bowler);
      if (b) b.maidens += 1;
    }
  }
  for (const b of bowlerMap.values()) {
    b.overs = formatOvers(b.legalBalls);
    b.economy = calculateRunRate(b.runs, b.legalBalls);
    b.isActive = Boolean(params.isLive && !params.isComplete && params.activeBowler === b.name);
  }

  // Close active unbroken partnership (only if a second batter was present or any runs/balls happened)
  if (
    currentStand.batter1 &&
    currentStand.batter2 &&
    !params.isComplete
  ) {
    partnerships.push({
      wicketNumber: wicketCounter + 1,
      batter1: currentStand.batter1,
      batter1Runs: currentStand.b1Runs,
      batter1Balls: currentStand.b1Balls,
      batter1NotOut: true,
      batter2: currentStand.batter2,
      batter2Runs: currentStand.b2Runs,
      batter2Balls: currentStand.b2Balls,
      batter2NotOut: true,
      totalRuns: currentStand.totalRuns,
      totalBalls: currentStand.totalBalls,
      isUnbroken: true,
    });
  } else if (
    currentStand.batter1 &&
    currentStand.batter2 &&
    params.isComplete &&
    (currentStand.totalRuns > 0 || currentStand.totalBalls > 0)
  ) {
    partnerships.push({
      wicketNumber: wicketCounter + 1,
      batter1: currentStand.batter1,
      batter1Runs: currentStand.b1Runs,
      batter1Balls: currentStand.b1Balls,
      batter1NotOut: true,
      batter2: currentStand.batter2,
      batter2Runs: currentStand.b2Runs,
      batter2Balls: currentStand.b2Balls,
      batter2NotOut: true,
      totalRuns: currentStand.totalRuns,
      totalBalls: currentStand.totalBalls,
      isUnbroken: true,
    });
  }

  // Mark active batters currently at the crease (strictly WITHOUT changing row order!)
  const batting = Array.from(batterMap.values());
  for (const bat of batting) {
    if (!bat.isOut) {
      const atCrease =
        params.isLive &&
        !params.isComplete &&
        (bat.name === params.activeStriker || bat.name === params.activeNonStriker);
      bat.isAtCrease = atCrease;
      bat.status = atCrease ? "Batting" : "not out";
    }
  }

  const battedNames = new Set(batting.map((b) => b.name));
  const yetToBat = params.playingXI.filter((name) => !battedNames.has(name));

  const lastBall = orderedBalls[orderedBalls.length - 1];
  return {
    innings: params.innings,
    team: params.team,
    teamShort: params.teamShort,
    bowlingTeam: params.bowlingTeam,
    hasStarted: true,
    isLive: params.isLive,
    isComplete: params.isComplete,
    playingXI: [...params.playingXI],
    batting,
    yetToBat,
    extras,
    total: {
      runs: lastBall.scoreRuns,
      wickets: lastBall.scoreWickets,
      legalBalls: lastBall.scoreLegalBalls,
      overs: formatOvers(lastBall.scoreLegalBalls),
      runRate: calculateRunRate(lastBall.scoreRuns, lastBall.scoreLegalBalls),
    },
    bowling: Array.from(bowlerMap.values()),
    fallOfWickets,
    partnerships,
  };
}
