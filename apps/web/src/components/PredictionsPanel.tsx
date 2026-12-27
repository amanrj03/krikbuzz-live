"use client";

import { useState } from "react";
import { Lock, CheckCircle2, AlertCircle } from "lucide-react";
import {
  getNextOverNumber,
  type LeaderboardEntryDTO,
  type MatchDTO,
  type PredictionBucket,
  type UserDTO,
} from "@krikbuzz/shared";
import { api, ApiError, type MyPrediction } from "@/lib/api";

interface PredictionsPanelProps {
  match: MatchDTO;
  token: string | null;
  user: UserDTO | null;
  myPredictions: MyPrediction[];
  leaderboard: LeaderboardEntryDTO[];
  startedOvers: Set<string>;
  onPredictionSaved: (pred: MyPrediction) => void;
  onRequireAuth: () => void;
  embedded?: boolean;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; sub: string }> = [
  { value: "0-5", label: "0–5", sub: "Tight" },
  { value: "6-10", label: "6–10", sub: "Steady" },
  { value: "11+", label: "11+", sub: "Big over" },
];

export function PredictionsPanel({
  match,
  token,
  user,
  myPredictions,
  leaderboard,
  startedOvers,
  onPredictionSaved,
  onRequireAuth,
  embedded = false,
}: PredictionsPanelProps) {
  const activeInnings = match.currentInnings;
  const currentOver = getNextOverNumber(match.legalBalls);
  const upcomingOver = Math.min(
    match.oversPerInnings,
    currentOver + (startedOvers.has(`${activeInnings}:${currentOver}`) ? 1 : 0)
  );

  const [selectedOver, setSelectedOver] = useState<number>(upcomingOver);
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const overs = Array.from({ length: match.oversPerInnings }, (_, i) => i + 1);
  const effectiveOver = Math.min(match.oversPerInnings, Math.max(1, selectedOver));
  const isLocked =
    match.status === "completed" ||
    startedOvers.has(`${activeInnings}:${effectiveOver}`) ||
    effectiveOver < currentOver;

  const existingForOver = myPredictions.find(
    (p) => p.innings === activeInnings && p.over === effectiveOver
  );

  async function handlePredict(bucket: PredictionBucket) {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    setFeedback(null);
    setSubmitting(bucket);
    try {
      const res = await api.submitPrediction(
        match.id,
        { innings: activeInnings, over: effectiveOver, bucket },
        token
      );
      onPredictionSaved(res.prediction);
      setFeedback({
        type: "ok",
        text: `Saved ${bucket} runs for Over ${effectiveOver}.`,
      });
    } catch (err) {
      setFeedback({
        type: "err",
        text:
          err instanceof ApiError ? err.message : "Could not submit prediction.",
      });
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div
      className={
        embedded
          ? "divide-y divide-[#E5E7EB]"
          : "divide-y divide-[#E5E7EB] border border-[#E5E7EB] bg-white"
      }
    >
      {/* Predict Over Runs */}
      <div className="p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
            Predict Over Runs
          </h3>
          <span className="text-[11px] font-medium text-[#4B5563]">
            Exact <strong className="text-[#006B54]">+10</strong> · Adjacent{" "}
            <strong className="text-[#111827]">+3</strong>
          </span>
        </div>

        {/* 1-based Over Selector */}
        <div
          className="mb-3 flex flex-wrap gap-1.5"
          role="group"
          aria-label="Select over number"
        >
          {overs.map((ov) => {
            const locked =
              match.status === "completed" ||
              startedOvers.has(`${activeInnings}:${ov}`) ||
              ov < currentOver;
            const picked = myPredictions.find(
              (p) => p.innings === activeInnings && p.over === ov
            );
            const active = effectiveOver === ov;
            return (
              <button
                key={ov}
                type="button"
                onClick={() => {
                  setSelectedOver(ov);
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? "border-[#006B54] bg-[#006B54] text-white"
                    : "border-[#E5E7EB] bg-[#F8FAFC] text-[#111827] hover:border-[#006B54]/50"
                }`}
              >
                Ov {ov}
                {locked && (
                  <Lock
                    className={`h-3 w-3 ${
                      active ? "text-emerald-200" : "text-[#9CA3AF]"
                    }`}
                  />
                )}
                {!locked && picked && (
                  <CheckCircle2
                    className={`h-3 w-3 ${
                      active ? "text-[#00E676]" : "text-[#006B54]"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <p className="mb-3 text-xs text-[#4B5563]">
          Innings {activeInnings} · Over{" "}
          <strong className="tabular-nums text-[#111827]">{effectiveOver}</strong>{" "}
          {existingForOver ? (
            <span className="text-[#006B54]">
              — Your pick: <strong>{existingForOver.bucket}</strong>
              {existingForOver.status === "scored"
                ? ` (${existingForOver.actualRuns} runs · +${existingForOver.points} pts)`
                : " (pending)"}
            </span>
          ) : isLocked ? (
            <span className="text-[#DC2626]">— Locked</span>
          ) : (
            <span className="text-[#006B54]">— Open</span>
          )}
        </p>

        <div className="grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const isPicked = existingForOver?.bucket === b.value;
            const disabled =
              isLocked || Boolean(existingForOver) || submitting !== null;
            return (
              <button
                key={b.value}
                type="button"
                disabled={disabled}
                onClick={() => void handlePredict(b.value)}
                className={`rounded border px-2 py-2.5 text-center transition ${
                  isPicked
                    ? "border-[#006B54] bg-[#ECFDF5] text-[#006B54]"
                    : disabled
                      ? "cursor-not-allowed border-[#E5E7EB] bg-[#F8FAFC] text-[#9CA3AF]"
                      : "border-[#E5E7EB] bg-white text-[#111827] hover:border-[#006B54] hover:bg-[#ECFDF5]"
                }`}
              >
                <span className="tabular-nums block text-sm font-bold">
                  {b.label}
                </span>
                <span className="block text-[10px] font-medium text-[#4B5563]">
                  {submitting === b.value ? "Saving…" : b.sub}
                </span>
              </button>
            );
          })}
        </div>

        {!user && (
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-3 w-full rounded bg-[#006B54] py-2 text-xs font-bold text-white transition hover:bg-[#004D3C]"
          >
            Sign in to predict
          </button>
        )}

        {feedback && (
          <div
            role="alert"
            className={`mt-3 flex items-center gap-2 rounded border px-3 py-2 text-xs ${
              feedback.type === "ok"
                ? "border-[#006B54]/30 bg-[#ECFDF5] text-[#006B54]"
                : "border-[#DC2626]/30 bg-[#FEF2F2] text-[#DC2626]"
            }`}
          >
            {feedback.type === "ok" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Leaderboard */}
      <div className="p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
            Leaderboard
          </h3>
          <span className="text-[11px] text-[#4B5563]">
            Top {leaderboard.length || 0}
          </span>
        </div>

        {leaderboard.length === 0 ? (
          <p className="py-5 text-center text-xs text-[#6B7280]">
            No predictions scored yet this innings.
          </p>
        ) : (
          <table className="w-full text-xs">
            <thead className="border-b border-[#E5E7EB] text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
              <tr>
                <th className="w-8 py-1.5 text-left">#</th>
                <th className="py-1.5 text-left">Fan</th>
                <th className="py-1.5 text-right">Hit</th>
                <th className="py-1.5 text-right">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E7EB]">
              {leaderboard.map((entry) => (
                <tr
                  key={entry.userId}
                  className={entry.userId === user?.id ? "bg-[#ECFDF5]" : ""}
                >
                  <td className="tabular-nums py-2 font-bold text-[#4B5563]">
                    {entry.rank}
                  </td>
                  <td className="py-2 font-semibold text-[#111827]">
                    {entry.userName}
                  </td>
                  <td className="tabular-nums py-2 text-right text-[#4B5563]">
                    {entry.exactHits}/{entry.scoredPredictions}
                  </td>
                  <td className="tabular-nums py-2 text-right font-bold text-[#006B54]">
                    {entry.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
