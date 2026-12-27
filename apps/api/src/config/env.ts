import "dotenv/config";

const DEFAULT_DEV_JWT_SECRET = "dev-krikbuzz-jwt-secret-change-in-production";
const nodeEnv = process.env.NODE_ENV || "development";
const rawJwtSecret = process.env.JWT_SECRET || "";
const corsOrigin = process.env.CORS_ORIGIN || "*";

if (nodeEnv === "production") {
  if (!rawJwtSecret || rawJwtSecret.length < 16 || rawJwtSecret === DEFAULT_DEV_JWT_SECRET) {
    throw new Error(
      "Fatal: JWT_SECRET must be set to a strong value (>= 16 chars, not the dev default) when NODE_ENV=production."
    );
  }
  if (corsOrigin === "*") {
    console.warn(
      "[config] CORS_ORIGIN is set to '*' in production. Set an explicit comma-separated allowlist for tighter security."
    );
  }
}

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv,
  instanceId: process.env.INSTANCE_ID || `api-${Math.random().toString(36).slice(2, 8)}`,
  corsOrigin,
  databaseUrl: process.env.DATABASE_URL || "postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz?schema=public",
  redisUrl: process.env.REDIS_URL || "redis://localhost:6379",
  jwtSecret: rawJwtSecret || DEFAULT_DEV_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  adminEmail: (process.env.ADMIN_EMAIL || "admin@krikbuzz.live").toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || "Admin@Krikbuzz2026!",
  adminName: process.env.ADMIN_NAME || "Match Admin",
  simulatorEnabled: process.env.SIMULATOR_ENABLED !== "false",
  demoOversPerInnings: Math.max(1, Number(process.env.DEMO_OVERS_PER_INNINGS || 5)),
  simulatorIntervalMs: Math.max(500, Math.min(2900, Number(process.env.SIMULATOR_INTERVAL_MS || 2500))),
  aiProvider: (process.env.AI_PROVIDER || "auto").toLowerCase() as "auto" | "gemini" | "groq" | "fallback",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.8-flash",
  groqApiKey: process.env.GROQ_API_KEY || "",
  groqModel: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
  aiTimeoutMs: Math.max(1000, Number(process.env.AI_TIMEOUT_MS || 6000)),
};
