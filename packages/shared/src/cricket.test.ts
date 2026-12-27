import { describe, expect, it } from "vitest";
import {
  bucketForOverRuns,
  buildInningsScorecard,
  calculateRequiredRunRate,
  calculateRunRate,
  formatBallOverLabel,
  formatOvers,
  getNextOverNumber,
  mergeAndSortBySeq,
  scorePrediction,
  type ScorecardBallInput,
} from "./cricket.js";

describe("cricket helpers", () => {
  it("formats legal balls into overs accurately", () => {
    expect(formatOvers(0)).toBe("0.0");
    expect(formatOvers(1)).toBe("0.1");
    expect(formatOvers(5)).toBe("0.5");
    expect(formatOvers(6)).toBe("1.0");
    expect(formatOvers(14)).toBe("2.2");
    expect(formatOvers(30)).toBe("5.0");
  });

  it("computes exact run rate and required run rate", () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(12, 6)).toBe(12);
    expect(calculateRunRate(19, 12)).toBe(9.5);
    expect(calculateRunRate(50, 20)).toBe(15);

    expect(calculateRequiredRunRate(null, 10, 6, 5)).toBeNull();
    expect(calculateRequiredRunRate(61, 31, 12, 5)).toBe(10); // 30 off 18 balls
    expect(calculateRequiredRunRate(61, 61, 20, 5)).toBe(0);
    expect(calculateRequiredRunRate(61, 55, 30, 5)).toBeNull();
  });

  it("keeps over numbers strictly 1-based", () => {
    expect(getNextOverNumber(0)).toBe(1);
    expect(getNextOverNumber(5)).toBe(1);
    expect(getNextOverNumber(6)).toBe(2);
    expect(getNextOverNumber(24)).toBe(5);
    expect(formatBallOverLabel(1, 1)).toBe("0.1");
    expect(formatBallOverLabel(1, 6)).toBe("0.6");
    expect(formatBallOverLabel(2, 3)).toBe("1.3");
  });

  it("maps runs to buckets and scores predictions accurately", () => {
    expect(bucketForOverRuns(0)).toBe("0-5");
    expect(bucketForOverRuns(5)).toBe("0-5");
    expect(bucketForOverRuns(6)).toBe("6-10");
    expect(bucketForOverRuns(10)).toBe("6-10");
    expect(bucketForOverRuns(11)).toBe("11+");
    expect(bucketForOverRuns(24)).toBe("11+");

    expect(scorePrediction("0-5", 4)).toEqual({
      actualBucket: "0-5",
      points: 10,
      isExact: true,
      isAdjacent: false,
    });
    expect(scorePrediction("0-5", 8)).toEqual({
      actualBucket: "6-10",
      points: 3,
      isExact: false,
      isAdjacent: true,
    });
    expect(scorePrediction("0-5", 14)).toEqual({
      actualBucket: "11+",
      points: 0,
      isExact: false,
      isAdjacent: false,
    });
    expect(scorePrediction("11+", 7)).toEqual({
      actualBucket: "6-10",
      points: 3,
      isExact: false,
      isAdjacent: true,
    });
  });

  it("merges and deduplicates missed + buffered seq events in strict order", () => {
    const { ordered, nextLastSeq } = mergeAndSortBySeq(
      10,
      [
        { seq: 10, v: "dup-old" },
        { seq: 12, v: "db-12" },
        { seq: 11, v: "db-11" },
        { seq: 13, v: "db-13" },
      ],
      [
        { seq: 13, v: "buf-13" },
        { seq: 15, v: "buf-15" },
        { seq: 14, v: "buf-14" },
      ]
    );
    expect(ordered.map((x) => x.seq)).toEqual([11, 12, 13, 14, 15]);
    expect(nextLastSeq).toBe(15);
  });

  it("preserves strict first-appearance batting order, maidens, extras, FoW, partnerships, and yetToBat", () => {
    const playingXI = ["Opener 1", "Opener 2", "No 3", "No 4", "No 5"];
    const balls: ScorecardBallInput[] = [
      // Over 1: Opener 1 scores 4, then gets bowled; No 3 arrives; 1 bye; 1 wide; then maiden? No, Over 1 has 4 + 1w + 1b = 6 total
      { seq: 1, innings: 1, overNumber: 1, ballInOver: 1, isLegal: true, runsBatter: 4, runsExtras: 0, extraType: "none", totalRuns: 4, isWicket: false, wicketType: null, dismissedBatter: null, striker: "Opener 1", nonStriker: "Opener 2", bowler: "Bowler A", scoreRuns: 4, scoreWickets: 0, scoreLegalBalls: 1 },
      { seq: 2, innings: 1, overNumber: 1, ballInOver: 2, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: true, wicketType: "bowled", dismissedBatter: "Opener 1", striker: "Opener 1", nonStriker: "Opener 2", bowler: "Bowler A", scoreRuns: 4, scoreWickets: 1, scoreLegalBalls: 2 },
      { seq: 3, innings: 1, overNumber: 1, ballInOver: 3, isLegal: true, runsBatter: 0, runsExtras: 1, extraType: "bye", totalRuns: 1, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "Opener 2", bowler: "Bowler A", scoreRuns: 5, scoreWickets: 1, scoreLegalBalls: 3 },
      { seq: 4, innings: 1, overNumber: 1, ballInOver: 3, isLegal: false, runsBatter: 0, runsExtras: 1, extraType: "wide", totalRuns: 1, isWicket: false, wicketType: null, dismissedBatter: null, striker: "Opener 2", nonStriker: "No 3", bowler: "Bowler A", scoreRuns: 6, scoreWickets: 1, scoreLegalBalls: 3 },
      { seq: 5, innings: 1, overNumber: 1, ballInOver: 4, isLegal: true, runsBatter: 6, runsExtras: 0, extraType: "none", totalRuns: 6, isWicket: false, wicketType: null, dismissedBatter: null, striker: "Opener 2", nonStriker: "No 3", bowler: "Bowler A", scoreRuns: 12, scoreWickets: 1, scoreLegalBalls: 4 },
      { seq: 6, innings: 1, overNumber: 1, ballInOver: 5, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: true, wicketType: "lbw", dismissedBatter: "Opener 2", striker: "Opener 2", nonStriker: "No 3", bowler: "Bowler A", scoreRuns: 12, scoreWickets: 2, scoreLegalBalls: 5 },
      { seq: 7, innings: 1, overNumber: 1, ballInOver: 6, isLegal: true, runsBatter: 0, runsExtras: 1, extraType: "legbye", totalRuns: 1, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 4", nonStriker: "No 3", bowler: "Bowler A", scoreRuns: 13, scoreWickets: 2, scoreLegalBalls: 6 },
      // Over 2: Bowler B bowls a true maiden (6 legal balls: 5 dots + 1 bye -> 0 runs charged to bowler!)
      { seq: 8, innings: 1, overNumber: 2, ballInOver: 1, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "No 4", bowler: "Bowler B", scoreRuns: 13, scoreWickets: 2, scoreLegalBalls: 7 },
      { seq: 9, innings: 1, overNumber: 2, ballInOver: 2, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "No 4", bowler: "Bowler B", scoreRuns: 13, scoreWickets: 2, scoreLegalBalls: 8 },
      { seq: 10, innings: 1, overNumber: 2, ballInOver: 3, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "No 4", bowler: "Bowler B", scoreRuns: 13, scoreWickets: 2, scoreLegalBalls: 9 },
      { seq: 11, innings: 1, overNumber: 2, ballInOver: 4, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "No 4", bowler: "Bowler B", scoreRuns: 13, scoreWickets: 2, scoreLegalBalls: 10 },
      { seq: 12, innings: 1, overNumber: 2, ballInOver: 5, isLegal: true, runsBatter: 0, runsExtras: 0, extraType: "none", totalRuns: 0, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "No 4", bowler: "Bowler B", scoreRuns: 13, scoreWickets: 2, scoreLegalBalls: 11 },
      { seq: 13, innings: 1, overNumber: 2, ballInOver: 6, isLegal: true, runsBatter: 0, runsExtras: 1, extraType: "bye", totalRuns: 1, isWicket: false, wicketType: null, dismissedBatter: null, striker: "No 3", nonStriker: "No 4", bowler: "Bowler B", scoreRuns: 14, scoreWickets: 2, scoreLegalBalls: 12 },
    ];

    const card = buildInningsScorecard({
      innings: 1,
      team: "Mumbai Mavericks",
      teamShort: "MUM",
      bowlingTeam: "Bengaluru Blazers",
      playingXI,
      balls,
      isLive: true,
      isComplete: false,
      activeStriker: "No 4",
      activeNonStriker: "No 3",
      activeBowler: "Bowler B",
    });

    // Strict first-appearance batting order (even though Opener 1 & Opener 2 are out!)
    expect(card.batting.map((b) => b.name)).toEqual(["Opener 1", "Opener 2", "No 3", "No 4"]);
    expect(card.batting[0].status).toBe("b Bowler A");
    expect(card.batting[1].status).toBe("lbw b Bowler A");
    expect(card.batting[2].isAtCrease).toBe(true);
    expect(card.batting[2].status).toBe("Batting");
    expect(card.batting[3].isAtCrease).toBe(true);
    expect(card.yetToBat).toEqual(["No 5"]);

    // Extras breakdown
    expect(card.extras).toEqual({ total: 4, wides: 1, noBalls: 0, byes: 2, legByes: 1 });

    // Maidens: Bowler A conceded 11 -> 0 maidens; Bowler B conceded 0 charged (1 bye ignored) -> 1 maiden!
    expect(card.bowling[0].name).toBe("Bowler A");
    expect(card.bowling[0].maidens).toBe(0);
    expect(card.bowling[0].wickets).toBe(2);
    expect(card.bowling[1].name).toBe("Bowler B");
    expect(card.bowling[1].maidens).toBe(1);
    expect(card.bowling[1].runs).toBe(0);
    expect(card.bowling[1].isActive).toBe(true);

    // Fall of wickets (chronological with exact score format)
    expect(card.fallOfWickets).toEqual([
      { batter: "Opener 1", score: "4-1", overs: "0.2", wicketNumber: 1 },
      { batter: "Opener 2", score: "12-2", overs: "0.5", wicketNumber: 2 },
    ]);

    // Partnerships (2 closed wicket stands + 1 active unbroken stand)
    expect(card.partnerships).toHaveLength(3);
    expect(card.partnerships[0]).toMatchObject({
      batter1: "Opener 1",
      batter1Runs: 4,
      batter1NotOut: false,
      batter2: "Opener 2",
      batter2NotOut: true,
      totalRuns: 4,
      isUnbroken: false,
    });
    expect(card.partnerships[1]).toMatchObject({
      totalRuns: 8, // 1 bye + 1 wide + 6 runs
      isUnbroken: false,
    });
    expect(card.partnerships[2]).toMatchObject({
      isUnbroken: true,
      batter1NotOut: true,
      batter2NotOut: true,
      totalRuns: 2, // 1 legbye + 1 bye
    });
  });
});
