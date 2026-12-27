import { describe, expect, it } from "vitest";
import { deterministicModeration, askMatchQuestion } from "./ai.service.js";
import type { MatchFactSheet } from "../ask/fact-sheet.js";

const mockFacts: MatchFactSheet = {
  match: {
    id: "demo",
    title: "Demo Match",
    teamA: "Mumbai Mavericks",
    teamB: "Bengaluru Blazers",
    status: "live",
    statusText: "1st Innings · Live",
    tossInfo: "MUM elected to bat",
    oversPerInnings: 5,
    currentInnings: 1,
    cycleNumber: 1,
    battingTeam: "Mumbai Mavericks",
    bowlingTeam: "Bengaluru Blazers",
    runs: 28,
    wickets: 1,
    overs: "2.0",
    runRate: 14,
    targetRuns: null,
    requiredRunRate: null,
    striker: "S. Yadav",
    nonStriker: "I. Kishan",
    bowler: "B. Kumar",
  },
  totalBallsRecorded: 12,
  topScorer: {
    name: "S. Yadav",
    team: "Mumbai Mavericks",
    innings: 1,
    runs: 18,
    balls: 7,
    fours: 3,
    sixes: 1,
    strikeRate: 257.1,
    status: "not out",
  },
  bestBowler: {
    name: "J. Hazlewood",
    team: "Bengaluru Blazers",
    innings: 1,
    legalBalls: 6,
    overs: "1.0",
    runs: 10,
    wickets: 1,
    economy: 10,
  },
  battingScorecard: [
    {
      name: "S. Yadav",
      team: "Mumbai Mavericks",
      innings: 1,
      runs: 18,
      balls: 7,
      fours: 3,
      sixes: 1,
      strikeRate: 257.1,
      status: "not out",
    },
    {
      name: "R. Sharma",
      team: "Mumbai Mavericks",
      innings: 1,
      runs: 8,
      balls: 5,
      fours: 2,
      sixes: 0,
      strikeRate: 160,
      status: "bowled (b J. Hazlewood)",
    },
  ],
  bowlingFigures: [
    {
      name: "J. Hazlewood",
      team: "Bengaluru Blazers",
      innings: 1,
      legalBalls: 6,
      overs: "1.0",
      runs: 10,
      wickets: 1,
      economy: 10,
    },
  ],
  overByOver: [
    { innings: 1, battingTeam: "Mumbai Mavericks", over: 1, runs: 10, wickets: 1, legalBalls: 6, balls: ["4", "W", "1", "4", "0", "1"] },
    { innings: 1, battingTeam: "Mumbai Mavericks", over: 2, runs: 18, wickets: 0, legalBalls: 6, balls: ["6", "4", "2", "1", "1", "4"] },
  ],
  fallOfWickets: [
    { innings: 1, batter: "R. Sharma", dismissal: "bowled", score: "4/1", overLabel: "0.2" },
  ],
  extras: { total: 2, wides: 2, noBalls: 0, byes: 0, legByes: 0 },
  recentBalls: [],
};

describe("AI moderation & grounded Ask guardrails", () => {
  it("allows clean passionate sports banter", () => {
    expect(deterministicModeration("What a massive six by Yadav!!").allowed).toBe(true);
    expect(deterministicModeration("Come on bowlers, tighten up the line").allowed).toBe(true);
  });

  it("blocks abusive, profane, threatening, and obfuscated messages", () => {
    expect(deterministicModeration("You are a fucking idiot").allowed).toBe(false);
    expect(deterministicModeration("kill yourself").allowed).toBe(false);
    expect(deterministicModeration("shut up f*ck you").allowed).toBe(false);
  });

  it("answers top scorer and best bowler strictly from stored facts", async () => {
    const top = await askMatchQuestion("Who is the top scorer?", mockFacts);
    expect(top.answerable).toBe(true);
    expect(top.answer).toContain("S. Yadav");
    expect(top.answer).toContain("18");

    const best = await askMatchQuestion("Who is the best bowler?", mockFacts);
    expect(best.answerable).toBe(true);
    expect(best.answer).toContain("J. Hazlewood");
    expect(best.answer).toContain("1/10");
  });

  it("refuses out-of-scope questions without inventing numbers", async () => {
    const weather = await askMatchQuestion("What is the weather forecast at the stadium?", mockFacts);
    expect(weather.answerable).toBe(false);

    const future = await askMatchQuestion("Who will win the match?", mockFacts);
    expect(future.answerable).toBe(false);

    const bio = await askMatchQuestion("What is Rohit Sharma's salary and age?", mockFacts);
    expect(bio.answerable).toBe(false);
  });
});
