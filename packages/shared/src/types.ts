import { z } from "zod";

export const UserRoleSchema = z.enum(["fan", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const PredictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const ExtraTypeSchema = z.enum(["none", "wide", "noball", "bye", "legbye"]);
export type ExtraType = z.infer<typeof ExtraTypeSchema>;

export const WicketTypeSchema = z.enum([
  "bowled",
  "caught",
  "lbw",
  "run_out",
  "stumped",
]);
export type WicketType = z.infer<typeof WicketTypeSchema>;

export const SignupSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(255),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
  name: z.string().trim().min(1, "Name is required").max(80),
});
export type SignupInput = z.infer<typeof SignupSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(255),
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginInput = z.infer<typeof LoginSchema>;

export const PredictionCreateSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1, "Over must be 1-based (>= 1)").max(50),
  bucket: PredictionBucketSchema,
});
export type PredictionCreateInput = z.infer<typeof PredictionCreateSchema>;

export const ChatCreateSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Message cannot be empty")
    .max(280, "Message must be 280 characters or fewer"),
});
export type ChatCreateInput = z.infer<typeof ChatCreateSchema>;

export const AskSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question is required")
    .max(300, "Question must be 300 characters or fewer"),
});
export type AskInput = z.infer<typeof AskSchema>;

export const SimulateActionSchema = z.object({
  action: z
    .enum(["step", "pause", "resume", "reset", "wicket", "six", "four", "wide", "noball"])
    .optional()
    .default("step"),
});
export type SimulateActionInput = z.infer<typeof SimulateActionSchema>;

export interface UserDTO {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  createdAt?: string;
}

export interface InningsSummaryDTO {
  innings: number;
  team: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  highlights: string[];
  generatedBy: "gemini" | "groq" | "fallback";
  createdAt: string;
}

export interface BallEventDTO {
  type: "ball";
  id: string;
  matchId: string;
  cycleNumber: number;
  seq: number;
  innings: number;
  /** Strictly 1-based over number (e.g., 1..5). */
  over: number;
  /** 1-based legal ball index within the over (or current slot for extras). */
  ballInOver: number;
  /** Formatted cricket notation such as "2.4". */
  overLabel: string;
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
  score: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
    target: number | null;
    requiredRunRate: number | null;
  };
  battingTeam: string;
  bowlingTeam: string;
  commentary: string | null;
  isOverComplete: boolean;
  isInningsComplete: boolean;
  isMatchComplete: boolean;
  serverTs: number;
  createdAt: string;
}

export interface CommentaryEventDTO {
  type: "commentary";
  matchId: string;
  seq: number;
  commentary: string;
  provider: "gemini" | "groq" | "fallback";
  serverTs: number;
}

export interface ChatMessageDTO {
  type: "chat";
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: string;
  serverTs: number;
}

export interface LeaderboardEntryDTO {
  rank: number;
  userId: string;
  userName: string;
  points: number;
  exactHits: number;
  adjacentHits: number;
  totalPredictions: number;
  scoredPredictions: number;
}

export interface LeaderboardEventDTO {
  type: "leaderboard";
  matchId: string;
  cycleNumber: number;
  innings: number;
  scoredOver: number;
  actualRuns: number;
  actualBucket: PredictionBucket;
  entries: LeaderboardEntryDTO[];
  serverTs: number;
}

export interface InningsSummaryEventDTO {
  type: "innings_summary";
  matchId: string;
  cycleNumber: number;
  summary: InningsSummaryDTO;
  serverTs: number;
}

export interface MatchResetEventDTO {
  type: "match_reset";
  matchId: string;
  cycleNumber: number;
  lastSeq: number;
  statusText: string;
  serverTs: number;
}

export interface MatchDTO {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  teamAShort: string;
  teamBShort: string;
  oversPerInnings: number;
  status: "live" | "completed" | "scheduled" | "innings_break";
  currentInnings: number;
  cycleNumber: number;
  lastSeq: number;
  battingTeam: string;
  bowlingTeam: string;
  tossInfo: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  targetRuns: number | null;
  requiredRunRate: number | null;
  firstInningsScore: {
    team: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  } | null;
  statusText: string;
  striker: string | null;
  nonStriker: string | null;
  bowler: string | null;
  inningsSummaries: InningsSummaryDTO[];
  updatedAt: string;
}

export interface SnapshotEventDTO {
  type: "snapshot";
  matchId: string;
  match: MatchDTO;
  lastSeq: number;
  instanceId?: string;
  serverTs: number;
}

export interface ScorecardBatterDTO {
  name: string;
  battingOrder: number; // Strictly 1-based first-appearance position
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  status: string; // e.g. "Batting", "not out", "b Siraj", "lbw b Dayal"
  isOut: boolean;
  isAtCrease: boolean;
}

export interface ScorecardBowlerDTO {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
  isActive: boolean;
}

export interface FallOfWicketDTO {
  batter: string;
  score: string; // e.g. "11-1"
  overs: string; // e.g. "1.2"
  wicketNumber: number;
}

export interface PartnershipDTO {
  wicketNumber: number;
  batter1: string;
  batter1Runs: number;
  batter1Balls: number;
  batter1NotOut: boolean;
  batter2: string;
  batter2Runs: number;
  batter2Balls: number;
  batter2NotOut: boolean;
  totalRuns: number;
  totalBalls: number;
  isUnbroken: boolean;
}

export interface InningsScorecardDTO {
  innings: number;
  team: string;
  teamShort: string;
  bowlingTeam: string;
  hasStarted: boolean;
  isLive: boolean;
  isComplete: boolean;
  playingXI: string[];
  batting: ScorecardBatterDTO[]; // Strictly in first-appearance order!
  yetToBat: string[];
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  total: {
    runs: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
  };
  bowling: ScorecardBowlerDTO[];
  fallOfWickets: FallOfWicketDTO[];
  partnerships: PartnershipDTO[];
}

export const ReactionEmojiSchema = z.enum(["🔥", "👏", "😱", "🏏"]);
export type ReactionEmoji = z.infer<typeof ReactionEmojiSchema>;

export interface ReactionEventDTO {
  type: "reaction";
  matchId: string;
  emoji: ReactionEmoji;
  count?: number;
  serverTs: number;
}

export type WSServerEvent =
  | BallEventDTO
  | CommentaryEventDTO
  | ChatMessageDTO
  | LeaderboardEventDTO
  | InningsSummaryEventDTO
  | MatchResetEventDTO
  | SnapshotEventDTO
  | ReactionEventDTO;
