import { Router } from "express";
import { SimulateActionSchema } from "@krikbuzz/shared";
import { prisma } from "../../db/prisma.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { HttpError } from "../../middleware/error.js";
import {
  resetMatchCycle,
  setSimulatorPaused,
  simulateNextBall,
  type ForcedDelivery,
} from "./simulator.service.js";

export const simulatorRouter = Router();

/**
 * Strictly ADMIN ONLY (401 unauthenticated, 403 for fan).
 */
simulatorRouter.post(
  "/matches/:id/simulate",
  requireAuth,
  requireRole("admin"),
  async (req, res, next) => {
    try {
      const matchId = String(req.params.id);
      const match = await prisma.match.findUnique({ where: { id: matchId } });
      if (!match) {
        throw new HttpError(404, `Match '${matchId}' not found`);
      }

      const { action } = SimulateActionSchema.parse(req.body ?? {});

      if (action === "pause") {
        await setSimulatorPaused(matchId, true);
        res.json({ ok: true, matchId, action: "pause", paused: true });
        return;
      }

      if (action === "resume") {
        await setSimulatorPaused(matchId, false);
        res.json({ ok: true, matchId, action: "resume", paused: false });
        return;
      }

      if (action === "reset") {
        const resetEvent = await resetMatchCycle(matchId);
        res.json({ ok: true, matchId, action: "reset", event: resetEvent });
        return;
      }

      const forcedMap: Partial<Record<string, ForcedDelivery>> = {
        wicket: "wicket",
        six: "six",
        four: "four",
        wide: "wide",
        noball: "noball",
      };

      const ball = await simulateNextBall(matchId, {
        forced: forcedMap[action],
        ignorePaused: true,
      });

      res.json({
        ok: true,
        matchId,
        action,
        ball,
      });
    } catch (err) {
      next(err);
    }
  }
);
