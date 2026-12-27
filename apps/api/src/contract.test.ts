import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { config } from "./config/env.js";
import { ensureSeedData } from "./db/bootstrap.js";
import { prisma } from "./db/prisma.js";
import { resetLocalChatRateLimits } from "./modules/chat/chat.router.js";
import { scoreCompletedOver } from "./modules/predictions/predictions.service.js";
import { resetMatchCycle, simulateNextBall } from "./modules/simulator/simulator.service.js";

// Contract tests run against a live PostgreSQL database when DATABASE_URL is reachable.
const runContractTests = process.env.RUN_CONTRACT_TESTS === "true";

describe.skipIf(!runContractTests)("Krikbuzz Live API Contract Tests", () => {
  const app = createApp();
  let fanToken = "";
  let adminToken = "";
  const testFanEmail = `fan-${Date.now()}@test.krikbuzz.live`;

  beforeAll(async () => {
    await prisma.$connect();
    await ensureSeedData();
    resetLocalChatRateLimits();
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: testFanEmail } });
    await prisma.$disconnect();
  });

  it("GET /api/health returns { status: 'ok' }", async () => {
    const res = await request(app).get("/api/health").expect(200);
    expect(res.body.status).toBe("ok");
  });

  it("POST /api/auth/signup creates a fan user (ignoring spoofed role) and login works", async () => {
    const signup = await request(app)
      .post("/api/auth/signup")
      .send({
        email: testFanEmail,
        password: "Password123!",
        name: "Test Fan",
        role: "admin", // Must be ignored by server!
      })
      .expect(201);

    expect(typeof signup.body.token).toBe("string");
    expect(signup.body.user.role).toBe("fan");
    fanToken = signup.body.token;

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: testFanEmail, password: "Password123!" })
      .expect(200);
    expect(typeof login.body.token).toBe("string");

    const adminLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: config.adminEmail, password: config.adminPassword })
      .expect(200);
    expect(adminLogin.body.user.role).toBe("admin");
    adminToken = adminLogin.body.token;
  });

  it("GET /api/matches includes match id 'demo'", async () => {
    const res = await request(app).get("/api/matches").expect(200);
    expect(Array.isArray(res.body.matches)).toBe(true);
    expect(res.body.matches.some((m: { id: string }) => m.id === "demo")).toBe(true);
  });

  it("POST /api/matches/demo/simulate enforces admin-only RBAC (401/403/200)", async () => {
    await request(app).post("/api/matches/demo/simulate").send({ action: "step" }).expect(401);
    await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ action: "step" })
      .expect(403);
    const adminRes = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ action: "four" })
      .expect(200);
    expect(adminRes.body.ok).toBe(true);
  });

  it("Predictions lock on first ball of over (1-based), prevent duplicates, and score accurately", async () => {
    await resetMatchCycle("demo");

    // Predict Over 1 (1-based) BEFORE any ball is bowled -> 201
    await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: "11+" })
      .expect(201);

    // Duplicate prediction for same over -> 409
    await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: "0-5" })
      .expect(409);

    // Bowl 6 fours (24 runs -> bucket "11+" -> exact 10 pts!)
    for (let i = 0; i < 6; i++) {
      await simulateNextBall("demo", { forced: "four", ignorePaused: true });
    }

    // Attempt to predict Over 1 after it started -> 409
    await request(app)
      .post("/api/matches/demo/predictions")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: "11+" })
      .expect(409);

    const match = await prisma.match.findUniqueOrThrow({ where: { id: "demo" } });
    await scoreCompletedOver({
      matchId: "demo",
      cycleNumber: match.cycleNumber,
      innings: 1,
      overNumber: 1,
    });

    const lb = await request(app).get("/api/matches/demo/leaderboard").expect(200);
    const fanEntry = lb.body.leaderboard.find((e: { userName: string }) => e.userName === "Test Fan");
    expect(fanEntry).toBeDefined();
    expect(fanEntry.points).toBe(10);
  });

  it("GET /api/matches/demo/balls?since=<seq> returns strictly ordered balls after seq", async () => {
    const all = await request(app).get("/api/matches/demo/balls?since=0").expect(200);
    expect(all.body.balls.length).toBeGreaterThanOrEqual(6);
    const midSeq = all.body.balls[2].seq;

    const after = await request(app).get(`/api/matches/demo/balls?since=${midSeq}`).expect(200);
    for (let i = 0; i < after.body.balls.length; i++) {
      expect(after.body.balls[i].seq).toBeGreaterThan(midSeq);
      if (i > 0) {
        expect(after.body.balls[i].seq).toBeGreaterThan(after.body.balls[i - 1].seq);
      }
    }
  });

  it("POST /api/matches/demo/chat enforces AI moderation (422) and 5/10s rate limit (429)", async () => {
    // 1. Abusive message -> 422
    const blocked = await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "You are a fucking idiot" })
      .expect(422);
    expect(blocked.body.reason).toBeTruthy();

    // Reset sliding window so the rate-limit assertion verifies exactly 5 allowed + 6th blocked
    resetLocalChatRateLimits();

    // 2. Clean messages: first 5 allowed, 6th returns 429
    for (let i = 1; i <= 5; i++) {
      await request(app)
        .post("/api/matches/demo/chat")
        .set("Authorization", `Bearer ${fanToken}`)
        .send({ text: `Great shot #${i}!` })
        .expect(201);
    }

    await request(app)
      .post("/api/matches/demo/chat")
      .set("Authorization", `Bearer ${fanToken}`)
      .send({ text: "Message #6 should be rate limited" })
      .expect(429);
  });

  it("POST /api/matches/demo/ask returns grounded answers and refuses out-of-scope questions", async () => {
    const grounded = await request(app)
      .post("/api/matches/demo/ask")
      .send({ question: "Who is the top scorer?" })
      .expect(200);
    expect(typeof grounded.body.answer).toBe("string");
    expect(grounded.body.answerable).toBe(true);

    const refused = await request(app)
      .post("/api/matches/demo/ask")
      .send({ question: "What is the weather forecast tomorrow?" })
      .expect(200);
    expect(refused.body.answerable).toBe(false);
  });
});
