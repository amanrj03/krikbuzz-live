import type {
  BallEventDTO,
  InningsSummaryDTO,
} from "@krikbuzz/shared";
import { config } from "../../config/env.js";
import type { MatchFactSheet } from "../ask/fact-sheet.js";

export type ActiveAIProvider = "gemini" | "groq" | "fallback";

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  category?: string;
  provider: ActiveAIProvider;
}

export interface AskResult {
  answer: string;
  answerable: boolean;
  sources: string[];
  provider: ActiveAIProvider;
}

export interface CommentaryResult {
  commentary: string;
  provider: ActiveAIProvider;
}

export function resolveAIProvider(): ActiveAIProvider {
  if (config.aiProvider === "fallback") return "fallback";
  if (config.aiProvider === "gemini") {
    return config.geminiApiKey ? "gemini" : "fallback";
  }
  if (config.aiProvider === "groq") {
    return config.groqApiKey ? "groq" : "fallback";
  }
  // Auto-detect whichever key is configured
  if (config.groqApiKey) return "groq";
  if (config.geminiApiKey) return "gemini";
  return "fallback";
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = config.aiTimeoutMs
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiJSON<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Gemini API ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error("Gemini returned empty text");
  return JSON.parse(rawText) as T;
}

async function callGroqJSON<T>(systemPrompt: string, userPrompt: string): Promise<T> {
  const res = await fetchWithTimeout("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.groqApiKey}`,
    },
    body: JSON.stringify({
      model: config.groqModel,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`Groq API ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data.choices?.[0]?.message?.content;
  if (!rawText) throw new Error("Groq returned empty text");
  return JSON.parse(rawText) as T;
}

const PROVIDER_COOLDOWN_MS = 60_000;
const providerCooldownUntil: Record<"gemini" | "groq", number> = {
  gemini: 0,
  groq: 0,
};

function isProviderOnCooldown(provider: "gemini" | "groq"): boolean {
  return Date.now() < providerCooldownUntil[provider];
}

function triggerProviderCooldown(provider: "gemini" | "groq", errMessage: string): void {
  if (/\b(429|503)\b|rate_limit|UNAVAILABLE/i.test(errMessage)) {
    const alreadyCooling = isProviderOnCooldown(provider);
    providerCooldownUntil[provider] = Date.now() + PROVIDER_COOLDOWN_MS;
    if (!alreadyCooling) {
      console.warn(
        `[ai] '${provider}' returned 429/503 — entering 60s cooldown backoff to keep logs clean & failover fast.`
      );
    }
  }
}

async function callLLMJSON<T>(
  systemPrompt: string,
  userPrompt: string
): Promise<{ result: T; provider: "gemini" | "groq" }> {
  const preferred = resolveAIProvider();
  if (preferred === "fallback") {
    throw new Error("No LLM provider configured");
  }

  const ordered: Array<"gemini" | "groq"> = [];
  const hasKey = (p: "gemini" | "groq") =>
    p === "gemini" ? Boolean(config.geminiApiKey) : Boolean(config.groqApiKey);

  if (hasKey(preferred) && !isProviderOnCooldown(preferred)) {
    ordered.push(preferred);
  }
  const secondary: "gemini" | "groq" = preferred === "groq" ? "gemini" : "groq";
  if (hasKey(secondary) && !isProviderOnCooldown(secondary)) {
    ordered.push(secondary);
  }

  if (ordered.length === 0) {
    throw new Error("All configured LLM providers are currently in 429/503 cooldown.");
  }

  let lastErr: unknown;
  for (const p of ordered) {
    try {
      const result =
        p === "gemini"
          ? await callGeminiJSON<T>(systemPrompt, userPrompt)
          : await callGroqJSON<T>(systemPrompt, userPrompt);
      return { result, provider: p };
    } catch (err) {
      lastErr = err;
      const msg = (err as Error).message || String(err);
      triggerProviderCooldown(p, msg);
      if (!isProviderOnCooldown(p)) {
        console.warn(`[ai] provider '${p}' failed:`, msg);
      }
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------
// 1. Non-blocking single-ball commentary (strictly from ball structured data)
// ---------------------------------------------------------------------------

function buildFallbackCommentary(ball: BallEventDTO): string {
  const label = `${ball.bowler} to ${ball.striker}`;
  if (ball.isWicket) {
    const how = (ball.wicketType || "out").replace("_", " ");
    return `OUT! ${label} — ${ball.dismissedBatter || ball.striker} is ${how}! Score ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs}).`;
  }
  if (ball.extraType === "wide") {
    return `${label} — Wide ball, ${ball.runsExtras} extra${ball.runsExtras > 1 ? "s" : ""} added. Score ${ball.score.runs}/${ball.score.wickets}.`;
  }
  if (ball.extraType === "noball") {
    return `${label} — No ball! ${ball.totalRuns} total run${ball.totalRuns !== 1 ? "s" : ""} off the delivery. Score ${ball.score.runs}/${ball.score.wickets}.`;
  }
  if (ball.extraType === "bye" || ball.extraType === "legbye") {
    return `${label} — ${ball.runsExtras} ${ball.extraType === "legbye" ? "leg bye" : "bye"}${ball.runsExtras > 1 ? "s" : ""} taken. Score ${ball.score.runs}/${ball.score.wickets}.`;
  }
  if (ball.runsBatter === 6) {
    return `SIX! ${label} — launches it high over the ropes for 6! Score ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs}).`;
  }
  if (ball.runsBatter === 4) {
    return `FOUR! ${label} — crunched cleanly to the boundary for 4. Score ${ball.score.runs}/${ball.score.wickets}.`;
  }
  if (ball.runsBatter === 0) {
    return `${label} — Dot ball, crisp bowling keeps it tight at ${ball.score.runs}/${ball.score.wickets}.`;
  }
  return `${label} — ${ball.runsBatter} run${ball.runsBatter > 1 ? "s" : ""} added to the total (${ball.score.runs}/${ball.score.wickets}).`;
}

export async function generateBallCommentary(ball: BallEventDTO): Promise<CommentaryResult> {
  // Smart quota throttle: reserve live LLM calls for high-leverage moments
  // (wickets, boundaries 4/6, end-of-over). Routine dots/1s/2s use crisp deterministic commentary.
  const isHighLeverage =
    ball.isWicket ||
    ball.runsBatter === 4 ||
    ball.runsBatter === 6 ||
    ball.isOverComplete;

  if (!isHighLeverage) {
    return { commentary: buildFallbackCommentary(ball), provider: "fallback" };
  }

  const provider = resolveAIProvider();
  if (provider === "fallback") {
    return { commentary: buildFallbackCommentary(ball), provider: "fallback" };
  }

  const structuredBall = {
    overLabel: ball.overLabel,
    innings: ball.innings,
    battingTeam: ball.battingTeam,
    bowlingTeam: ball.bowlingTeam,
    bowler: ball.bowler,
    striker: ball.striker,
    runsBatter: ball.runsBatter,
    runsExtras: ball.runsExtras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedBatter: ball.dismissedBatter,
    scoreAfter: `${ball.score.runs}/${ball.score.wickets}`,
    oversAfter: ball.score.overs,
    runRateAfter: ball.score.runRate,
  };

  const systemPrompt = `You are a crisp cricket commentator. Write EXACTLY ONE lively sentence of commentary (max 24 words) using ONLY the JSON delivery data provided. Never invent shot types not implied by runs, stadium details, crowd reactions, or unprovided statistics. Return JSON: {"commentary": "..."}.`;

  try {
    const { result, provider: used } = await callLLMJSON<{ commentary: string }>(
      systemPrompt,
      JSON.stringify(structuredBall)
    );
    const line = typeof result.commentary === "string" ? result.commentary.trim() : "";
    if (!line) throw new Error("Empty commentary");
    return { commentary: line, provider: used };
  } catch {
    return { commentary: buildFallbackCommentary(ball), provider: "fallback" };
  }
}

// ---------------------------------------------------------------------------
// 2. Chat AI moderation (fast deterministic pre-check + optional LLM check)
// ---------------------------------------------------------------------------

const ABUSIVE_PATTERNS: Array<{ regex: RegExp; category: string; reason: string }> = [
  {
    regex: /\b(kill\s+yourself|kys|i\s+will\s+kill|die\s+you|murder\s+you|rape)\b/i,
    category: "threat",
    reason: "Threats or violent language are not allowed in fan chat.",
  },
  {
    regex: /\b(fuck(?:ing|er|ed)?|shit(?:ty|head)?|bitch(?:es)?|bastard|asshole|dickhead|motherfucker|cunt|whore|slut|retard(?:ed)?|chutiya|madarchod|behenchod|bhosdike|randi|gandu|harami)\b/i,
    category: "profanity_abuse",
    reason: "Abusive or profane language is blocked by moderation.",
  },
  {
    regex: /\b(nigger|nigga|faggot|kike|paki|chink|spic)\b/i,
    category: "hate_speech",
    reason: "Hate speech or slurs are strictly prohibited.",
  },
  {
    regex: /\b(stupid\s+idiot|you\s+are\s+trash|scam\s+link|buy\s+crypto\s+now|free\s+betting\s+tip)\b/i,
    category: "harassment_spam",
    reason: "Harassment or promotional spam is not permitted.",
  },
];

export function deterministicModeration(text: string): ModerationResult {
  const normalized = text.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  for (const rule of ABUSIVE_PATTERNS) {
    if (rule.regex.test(normalized)) {
      return {
        allowed: false,
        category: rule.category,
        reason: rule.reason,
        provider: "fallback",
      };
    }
  }
  // Anti-obfuscation check (e.g., "f*ck", "f**k", "b!tch", "sh1t", "a$$hole")
  const obfuscatedPatterns = [
    /\bf[\*\._\-a-z]{1,2}ck\b/i,
    /\bs[\*\._\-]?h[\*\._\-1!i]t\b/i,
    /\bb[\*\._\-1!i]tch\b/i,
    /\ba[\*\._\-$5s]{2}h[o0\*]le\b/i,
  ];
  for (const regex of obfuscatedPatterns) {
    if (regex.test(normalized)) {
      return {
        allowed: false,
        category: "profanity_abuse",
        reason: "Abusive or profane language is blocked by moderation.",
        provider: "fallback",
      };
    }
  }
  const deobfuscated = normalized
    .replace(/[@4]/g, "a")
    .replace(/[1!]/g, "i")
    .replace(/[0]/g, "o")
    .replace(/[$5]/g, "s")
    .replace(/[\*\._\-]+/g, "");
  for (const rule of ABUSIVE_PATTERNS) {
    if (rule.category !== "harassment_spam" && rule.regex.test(deobfuscated)) {
      return {
        allowed: false,
        category: rule.category,
        reason: rule.reason,
        provider: "fallback",
      };
    }
  }
  return { allowed: true, provider: "fallback" };
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  // Always run fast deterministic filter first (zero latency, catches obvious abuse)
  const localCheck = deterministicModeration(text);
  if (!localCheck.allowed) {
    return localCheck;
  }

  const provider = resolveAIProvider();
  if (provider === "fallback") {
    return localCheck;
  }

  const systemPrompt = `You are a strict live-sports chat moderator for a family-friendly cricket app. Block hate speech, slurs, profanity, harassment, threats, sexual content, match-fixing accusations directed as abuse, or spam/scam links. Allow passionate but clean sports banter ("what a six!", "terrible shot", "come on bowlers"). Return ONLY valid JSON: {"allowed": boolean, "category": string, "reason": string}.`;

  try {
    const { result, provider: used } = await callLLMJSON<{
      allowed: boolean;
      category?: string;
      reason?: string;
    }>(systemPrompt, JSON.stringify({ message: text }));

    if (typeof result.allowed !== "boolean") {
      return localCheck;
    }
    return {
      allowed: result.allowed,
      category: result.category,
      reason: result.allowed ? undefined : result.reason || "Message flagged by AI moderation.",
      provider: used,
    };
  } catch {
    // Fail-safe to deterministic filter if LLM times out
    return localCheck;
  }
}

// ---------------------------------------------------------------------------
// 3. Grounded "Ask the Match" Q&A (zero hallucination from verified facts)
// ---------------------------------------------------------------------------

function answerDeterministically(question: string, facts: MatchFactSheet): AskResult {
  const q = question.toLowerCase();

  // Explicit refusal guardrails for out-of-scope questions
  const unanswerableHints = [
    "weather",
    "rain",
    "temperature",
    "forecast",
    "pitch report",
    "umpire",
    "referee",
    "stadium",
    "crowd",
    "attendance",
    "tickets",
    "odds",
    "betting",
    "who will win",
    "who's going to win",
    "predict",
    "future",
    "next ball",
    "birthday",
    "age",
    "height",
    "salary",
    "ipl contract",
    "net worth",
    "wife",
    "coach",
    "world cup",
    "history",
    "head to head",
    "previous match",
    "last year",
    "commentator",
    "broadcast",
    "tv channel",
    "stream",
  ];
  if (unanswerableHints.some((hint) => q.includes(hint))) {
    return {
      answer:
        "I can only answer questions using verified live match data stored in Krikbuzz Live (score, overs, batters, bowlers, wickets, over-by-over runs, and partnerships). I don't have reliable data to answer that question.",
      answerable: false,
      sources: ["match_fact_sheet_guardrail"],
      provider: "fallback",
    };
  }

  if (facts.totalBallsRecorded === 0) {
    return {
      answer:
        "No deliveries have been bowled yet in the current match cycle. Ask again once play is underway!",
      answerable: false,
      sources: ["match_summary"],
      provider: "fallback",
    };
  }

  // Top scorer
  if (
    q.includes("top scorer") ||
    q.includes("highest scorer") ||
    q.includes("most runs") ||
    q.includes("leading run") ||
    q.includes("who scored the most")
  ) {
    const top = facts.topScorer;
    if (!top) {
      return {
        answer: "No batter has scored runs yet according to the stored match data.",
        answerable: false,
        sources: ["batting_scorecard"],
        provider: "fallback",
      };
    }
    return {
      answer: `${top.name} (${top.team}) is the top scorer with ${top.runs} runs off ${top.balls} balls (SR ${top.strikeRate}, ${top.fours} fours, ${top.sixes} sixes).`,
      answerable: true,
      sources: ["batting_scorecard"],
      provider: "fallback",
    };
  }

  // Best bowler / most wickets
  if (
    q.includes("best bowler") ||
    q.includes("most wickets") ||
    q.includes("top bowler") ||
    q.includes("leading wicket")
  ) {
    const best = facts.bestBowler;
    if (!best) {
      return {
        answer: "No bowling figures have been recorded yet in the stored match data.",
        answerable: false,
        sources: ["bowling_figures"],
        provider: "fallback",
      };
    }
    return {
      answer: `${best.name} (${best.team}) has the best bowling figures: ${best.wickets}/${best.runs} in ${best.overs} overs (economy ${best.economy}).`,
      answerable: true,
      sources: ["bowling_figures"],
      provider: "fallback",
    };
  }

  // Over specific query (e.g., "over 2")
  const overMatch = q.match(/over\s+(\d+)/);
  if (overMatch) {
    const overNum = Number(overMatch[1]);
    const matching = facts.overByOver.filter((o) => o.over === overNum);
    if (matching.length === 0) {
      return {
        answer: `Over ${overNum} has not been bowled yet in the current match cycle.`,
        answerable: false,
        sources: ["over_by_over"],
        provider: "fallback",
      };
    }
    const text = matching
      .map(
        (o) =>
          `Innings ${o.innings} (${o.battingTeam}) Over ${o.over}: ${o.runs} run${o.runs === 1 ? "" : "s"}, ${o.wickets} wicket${o.wickets === 1 ? "" : "s"} (${o.balls.join(" ")})`
      )
      .join(" | ");
    return {
      answer: text,
      answerable: true,
      sources: ["over_by_over"],
      provider: "fallback",
    };
  }

  // Last over / latest over
  if (q.includes("last over") || q.includes("recent over") || q.includes("previous over")) {
    const lastOver = facts.overByOver[facts.overByOver.length - 1];
    if (!lastOver) {
      return {
        answer: "No overs have been recorded yet.",
        answerable: false,
        sources: ["over_by_over"],
        provider: "fallback",
      };
    }
    return {
      answer: `In the latest recorded over (Innings ${lastOver.innings}, Over ${lastOver.over}), ${lastOver.battingTeam} scored ${lastOver.runs} runs and lost ${lastOver.wickets} wicket${lastOver.wickets === 1 ? "" : "s"} (${lastOver.balls.join(" ")}).`,
      answerable: true,
      sources: ["over_by_over"],
      provider: "fallback",
    };
  }

  // Boundaries: sixes / fours
  if (q.includes("six") || q.includes("6s") || q.includes("four") || q.includes("4s") || q.includes("boundar")) {
    const totalFours = facts.battingScorecard.reduce((acc, b) => acc + b.fours, 0);
    const totalSixes = facts.battingScorecard.reduce((acc, b) => acc + b.sixes, 0);
    return {
      answer: `So far in this match cycle, batters have hit ${totalFours} four${totalFours === 1 ? "" : "s"} and ${totalSixes} six${totalSixes === 1 ? "" : "es"}.`,
      answerable: true,
      sources: ["batting_scorecard"],
      provider: "fallback",
    };
  }

  // Current score / run rate / status / target
  if (
    q.includes("score") ||
    q.includes("run rate") ||
    q.includes("target") ||
    q.includes("how many runs") ||
    q.includes("wickets") ||
    q.includes("who is batting") ||
    q.includes("who is bowling") ||
    q.includes("status") ||
    q.includes("match")
  ) {
    const base = `${facts.match.battingTeam} are ${facts.match.runs}/${facts.match.wickets} in ${facts.match.overs} overs (run rate ${facts.match.runRate}).`;
    const chase =
      facts.match.targetRuns !== null
        ? ` Target is ${facts.match.targetRuns} (required run rate ${facts.match.requiredRunRate ?? "N/A"}).`
        : "";
    const players =
      facts.match.striker && facts.match.bowler
        ? ` On strike: ${facts.match.striker}, bowler: ${facts.match.bowler}.`
        : "";
    return {
      answer: `${base}${chase}${players}`,
      answerable: true,
      sources: ["match_summary"],
      provider: "fallback",
    };
  }

  // Individual player lookup
  const matchedBatter = facts.battingScorecard.find((b) =>
    q.includes(b.name.toLowerCase()) || q.includes(b.name.toLowerCase().split(" ").slice(-1)[0])
  );
  if (matchedBatter) {
    return {
      answer: `${matchedBatter.name} (${matchedBatter.team}) has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate}, status: ${matchedBatter.status}).`,
      answerable: true,
      sources: ["batting_scorecard"],
      provider: "fallback",
    };
  }
  const matchedBowler = facts.bowlingFigures.find((b) =>
    q.includes(b.name.toLowerCase()) || q.includes(b.name.toLowerCase().split(" ").slice(-1)[0])
  );
  if (matchedBowler) {
    return {
      answer: `${matchedBowler.name} (${matchedBowler.team}) has bowled ${matchedBowler.overs} overs, taking ${matchedBowler.wickets} wicket${matchedBowler.wickets === 1 ? "" : "s"} for ${matchedBowler.runs} runs (economy ${matchedBowler.economy}).`,
      answerable: true,
      sources: ["bowling_figures"],
      provider: "fallback",
    };
  }

  // Fall of wickets
  if (q.includes("fall of wicket") || q.includes("fow") || q.includes("who got out")) {
    if (facts.fallOfWickets.length === 0) {
      return {
        answer: "No wickets have fallen yet in the current match cycle.",
        answerable: true,
        sources: ["fall_of_wickets"],
        provider: "fallback",
      };
    }
    const list = facts.fallOfWickets
      .map((w) => `${w.batter} (${w.dismissal}) at ${w.score} (${w.overLabel})`)
      .join(", ");
    return {
      answer: `Fall of wickets: ${list}.`,
      answerable: true,
      sources: ["fall_of_wickets"],
      provider: "fallback",
    };
  }

  // Extras
  if (q.includes("extra") || q.includes("wide") || q.includes("no ball") || q.includes("noball")) {
    return {
      answer: `Extras conceded so far: ${facts.extras.total} (wides: ${facts.extras.wides}, no-balls: ${facts.extras.noBalls}, byes: ${facts.extras.byes}, leg-byes: ${facts.extras.legByes}).`,
      answerable: true,
      sources: ["extras"],
      provider: "fallback",
    };
  }

  // Default strict refusal when we can't verify the question against stored facts
  return {
    answer:
      "I cannot answer that from the stored match data. I can only verify current score, overs, run rate, target, top scorer, best bowler, batting/bowling stats, extras, fall of wickets, and over-by-over summaries.",
    answerable: false,
    sources: ["match_fact_sheet_guardrail"],
    provider: "fallback",
  };
}

export async function askMatchQuestion(
  question: string,
  facts: MatchFactSheet
): Promise<AskResult> {
  const provider = resolveAIProvider();
  if (provider === "fallback") {
    return answerDeterministically(question, facts);
  }

  const systemPrompt = `You are Krikbuzz Live's strictly factual cricket assistant.
RULES (NON-NEGOTIABLE):
1. Answer ONLY using the exact JSON data in MATCH_FACTS provided by the user.
2. NEVER invent, estimate, extrapolate, or recall any number, player bio, weather, odds, history, or future outcome not explicitly present in MATCH_FACTS.
3. If the question cannot be answered purely from MATCH_FACTS (e.g., weather, predictions, umpire names, stadium, player age, past matches, missing stats), set "answerable": false and politely refuse stating what data is unavailable.
4. Keep "answer" concise (1-3 sentences) and cite exact numbers verbatim from MATCH_FACTS.
Return ONLY JSON matching: {"answer": string, "answerable": boolean, "sources": string[]}.`;

  try {
    const { result, provider: used } = await callLLMJSON<{
      answer: string;
      answerable: boolean;
      sources?: string[];
    }>(
      systemPrompt,
      `QUESTION: ${question}\n\nMATCH_FACTS:\n${JSON.stringify(facts)}`
    );
    if (typeof result.answer !== "string" || !result.answer.trim()) {
      return answerDeterministically(question, facts);
    }
    return {
      answer: result.answer.trim(),
      answerable: Boolean(result.answerable),
      sources: Array.isArray(result.sources) ? result.sources.map(String) : ["match_fact_sheet"],
      provider: used,
    };
  } catch {
    return answerDeterministically(question, facts);
  }
}

// ---------------------------------------------------------------------------
// 4. G2: Innings Summary with 3 grounded highlights
// ---------------------------------------------------------------------------

export async function generateInningsSummary(params: {
  innings: number;
  team: string;
  runs: number;
  wickets: number;
  overs: string;
  runRate: number;
  topBatter: { name: string; runs: number; balls: number } | null;
  bestBowler: { name: string; wickets: number; runs: number; overs: string } | null;
  fours: number;
  sixes: number;
  extras: number;
}): Promise<InningsSummaryDTO> {
  const fallbackHighlights = [
    `${params.team} posted ${params.runs}/${params.wickets} in ${params.overs} overs at a run rate of ${params.runRate}.`,
    params.topBatter
      ? `${params.topBatter.name} led the batting with ${params.topBatter.runs} off ${params.topBatter.balls} balls (${params.fours} fours, ${params.sixes} sixes team total).`
      : `The batting side hit ${params.fours} fours and ${params.sixes} sixes with ${params.extras} extras.`,
    params.bestBowler
      ? `${params.bestBowler.name} stood out with the ball: ${params.bestBowler.wickets}/${params.bestBowler.runs} in ${params.bestBowler.overs} overs.`
      : `Extras accounted for ${params.extras} runs during the innings.`,
  ];

  const provider = resolveAIProvider();
  if (provider === "fallback") {
    return {
      innings: params.innings,
      team: params.team,
      runs: params.runs,
      wickets: params.wickets,
      overs: params.overs,
      runRate: params.runRate,
      highlights: fallbackHighlights,
      generatedBy: "fallback",
      createdAt: new Date().toISOString(),
    };
  }

  const systemPrompt = `Summarize a completed cricket innings into EXACTLY 3 crisp highlight bullets (each max 20 words) using ONLY the JSON stats provided. Never invent numbers. Return JSON: {"highlights": [string, string, string]}.`;

  try {
    const { result, provider: used } = await callLLMJSON<{ highlights: string[] }>(
      systemPrompt,
      JSON.stringify(params)
    );
    const highlights = Array.isArray(result.highlights)
      ? result.highlights.filter((h) => typeof h === "string" && h.trim()).slice(0, 3)
      : [];
    if (highlights.length !== 3) throw new Error("Invalid highlight count");
    return {
      innings: params.innings,
      team: params.team,
      runs: params.runs,
      wickets: params.wickets,
      overs: params.overs,
      runRate: params.runRate,
      highlights,
      generatedBy: used,
      createdAt: new Date().toISOString(),
    };
  } catch {
    return {
      innings: params.innings,
      team: params.team,
      runs: params.runs,
      wickets: params.wickets,
      overs: params.overs,
      runRate: params.runRate,
      highlights: fallbackHighlights,
      generatedBy: "fallback",
      createdAt: new Date().toISOString(),
    };
  }
}
