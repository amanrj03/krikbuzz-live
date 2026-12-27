import { Router } from "express";
import { AskSchema } from "@krikbuzz/shared";
import { HttpError } from "../../middleware/error.js";
import { askMatchQuestion } from "../ai/ai.service.js";
import { buildMatchFactSheet } from "./fact-sheet.js";

export const askRouter = Router();

askRouter.post("/matches/:id/ask", async (req, res, next) => {
  try {
    const matchId = req.params.id;
    const { question } = AskSchema.parse(req.body);

    const facts = await buildMatchFactSheet(matchId);
    if (!facts) {
      throw new HttpError(404, `Match '${matchId}' not found`);
    }

    const result = await askMatchQuestion(question, facts);
    res.json({
      answer: result.answer,
      answerable: result.answerable,
      sources: result.sources,
      provider: result.provider,
    });
  } catch (err) {
    next(err);
  }
});
