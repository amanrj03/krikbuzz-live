import type {
  BallEventDTO,
  ChatMessageDTO,
  InningsScorecardDTO,
  LeaderboardEntryDTO,
  MatchDTO,
  PredictionBucket,
  UserDTO,
} from "@krikbuzz/shared";

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

function deriveWsUrl(apiUrl: string): string {
  try {
    const parsed = new URL(apiUrl);
    const protocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${parsed.host}/ws`;
  } catch {
    return "ws://localhost:4000/ws";
  }
}

export const WS_URL =
  process.env.NEXT_PUBLIC_WS_URL || deriveWsUrl(API_URL);

export interface ScorecardBatter {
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

export interface ScorecardBowler {
  name: string;
  team: string;
  innings: number;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  economy: number;
}

export interface ScorecardOver {
  innings: number;
  battingTeam: string;
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  balls: string[];
}

export interface ScorecardData {
  batting: ScorecardBatter[];
  bowling: ScorecardBowler[];
  overByOver: ScorecardOver[];
  fallOfWickets: Array<{
    innings: number;
    batter: string;
    dismissal: string;
    score: string;
    overLabel: string;
  }>;
  extras: {
    total: number;
    wides: number;
    noBalls: number;
    byes: number;
    legByes: number;
  };
  inningsScorecards?: InningsScorecardDTO[];
}

export interface MyPrediction {
  id: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  actualRuns: number | null;
  actualBucket: PredictionBucket | null;
  points: number;
  status: "pending" | "scored";
  createdAt: string;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.reason || data.error || `Request failed (${res.status})`),
      data
    );
  }
  return data as T;
}

export const api = {
  signup: (body: { email: string; password: string; name: string }) =>
    request<{ token: string; user: UserDTO }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: UserDTO }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  me: (token: string) =>
    request<{ user: UserDTO }>("/api/auth/me", { token }),

  listMatches: () => request<{ matches: MatchDTO[] }>("/api/matches"),

  getMatch: (matchId: string) =>
    request<{ match: MatchDTO; scorecard: ScorecardData | null }>(
      `/api/matches/${encodeURIComponent(matchId)}`
    ),

  getBalls: (matchId: string, since = 0, cycle?: number) =>
    request<{ matchId: string; since: number; lastSeq: number; balls: BallEventDTO[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}${
        cycle !== undefined ? `&cycle=${cycle}` : ""
      }`
    ),

  getLeaderboard: (matchId: string) =>
    request<{ matchId: string; cycleNumber: number; leaderboard: LeaderboardEntryDTO[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`
    ),

  getMyPredictions: (matchId: string, token: string) =>
    request<{ cycleNumber: number; predictions: MyPrediction[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token }
    ),

  submitPrediction: (
    matchId: string,
    body: { innings: number; over: number; bucket: PredictionBucket },
    token: string
  ) =>
    request<{ prediction: MyPrediction }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: "POST", body: JSON.stringify(body), token }
    ),

  getChat: (matchId: string) =>
    request<{ messages: ChatMessageDTO[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`
    ),

  sendChat: (matchId: string, text: string, token: string) =>
    request<{ message: ChatMessageDTO }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      { method: "POST", body: JSON.stringify({ text }), token }
    ),

  askMatch: (matchId: string, question: string) =>
    request<{
      answer: string;
      answerable: boolean;
      sources: string[];
      provider: string;
    }>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: "POST",
      body: JSON.stringify({ question }),
    }),

  simulate: (
    matchId: string,
    action: "step" | "pause" | "resume" | "reset" | "wicket" | "six" | "four" | "wide" | "noball",
    token: string
  ) =>
    request<{ ok: boolean; action: string; ball?: BallEventDTO | null }>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: "POST", body: JSON.stringify({ action }), token }
    ),
};
