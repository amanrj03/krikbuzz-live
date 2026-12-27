import express from "express";
import cors from "cors";
import helmet from "helmet";
import { config } from "./config/env.js";
import { errorHandler } from "./middleware/error.js";
import { resolveAIProvider } from "./modules/ai/ai.service.js";
import { askRouter } from "./modules/ask/ask.router.js";
import { authRouter } from "./modules/auth/auth.router.js";
import { chatRouter } from "./modules/chat/chat.router.js";
import { matchesRouter } from "./modules/matches/matches.router.js";
import { predictionsRouter } from "./modules/predictions/predictions.router.js";
import { simulatorRouter } from "./modules/simulator/simulator.router.js";

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use(
    cors({
      origin: config.corsOrigin === "*" ? true : config.corsOrigin.split(",").map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: "1mb" }));

  // Required health contract: { "status": "ok" }
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      instanceId: config.instanceId,
      aiProvider: resolveAIProvider(),
    });
  });

  app.use("/api/auth", authRouter);
  app.use("/api", matchesRouter);
  app.use("/api", predictionsRouter);
  app.use("/api", chatRouter);
  app.use("/api", askRouter);
  app.use("/api", simulatorRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: "Endpoint not found" });
  });

  app.use(errorHandler);
  return app;
}
