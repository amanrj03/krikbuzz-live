"use client";

import { useEffect } from "react";
import { X, WifiOff, Activity, ShieldCheck } from "lucide-react";
import type { ConnectionState } from "@/hooks/useMatchSocket";

export interface LastGroundingProof {
  question: string;
  answer: string;
  answerable: boolean;
  provider: string;
  sources: string[];
  timestamp: string;
}

interface EvaluatorDrawerProps {
  open: boolean;
  onClose: () => void;
  status: ConnectionState;
  instanceId: string | null;
  lastLatencyMs: number | null;
  lastSeq: number;
  reconnectCount: number;
  replayedCount: number;
  dropCountdownSec: number;
  onSimulateDrop: () => void;
  groundingProof: LastGroundingProof | null;
}

export function EvaluatorDrawer({
  open,
  onClose,
  status,
  instanceId,
  lastLatencyMs,
  lastSeq,
  reconnectCount,
  replayedCount,
  dropCountdownSec,
  onSimulateDrop,
  groundingProof,
}: EvaluatorDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-label="Under the Hood System Inspector"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#E5E7EB] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#111827] px-4 py-3 text-white">
          <div>
            <h2 className="text-sm font-bold">Under the Hood · System Inspector</h2>
            <p className="text-[11px] text-slate-300">
              Live telemetry, reconnect replay test & AI grounding proof
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close System Inspector"
            className="rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {/* 1. Simulate 5s Network Drop */}
          <section className="border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
            <div className="mb-1.5 flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#111827]">
              <WifiOff className="h-3.5 w-3.5 text-[#DC2626]" />
              Reconnect Replay Drill
            </div>
            <p className="mb-3 text-[12px] leading-relaxed text-[#4B5563]">
              Closes the WebSocket for 5 seconds (activating{" "}
              <strong className="text-[#111827]">OFFLINE · CACHED</strong>), then
              reconnects with{" "}
              <code className="rounded bg-[#E5E7EB] px-1 py-0.5 font-mono text-[11px]">
                ?since={lastSeq}
              </code>{" "}
              and tags every caught-up ball with a{" "}
              <strong className="text-[#006B54]">Replayed</strong> pill.
            </p>
            <button
              type="button"
              disabled={dropCountdownSec > 0}
              onClick={onSimulateDrop}
              className="w-full rounded bg-[#DC2626] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#B91C1C] disabled:opacity-60"
            >
              {dropCountdownSec > 0
                ? `Simulating offline… reconnecting in ${dropCountdownSec}s`
                : "Simulate 5s Network Drop"}
            </button>
          </section>

          {/* 2. Live Telemetry */}
          <section className="border border-[#E5E7EB] bg-white">
            <div className="flex items-center gap-1.5 border-b border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2 font-bold uppercase tracking-wider text-[#111827]">
              <Activity className="h-3.5 w-3.5 text-[#006B54]" />
              Live Telemetry
            </div>
            <dl className="divide-y divide-[#E5E7EB] text-xs">
              <div className="flex justify-between px-3.5 py-2.5">
                <dt className="text-[#4B5563]">WS State</dt>
                <dd className="font-mono font-bold uppercase text-[#006B54]">
                  {status}
                </dd>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <dt className="text-[#4B5563]">Connected API Instance</dt>
                <dd className="font-mono font-bold text-[#111827]">
                  {instanceId || "connecting…"}
                </dd>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <dt className="text-[#4B5563]">Last Ball Delivery Latency</dt>
                <dd className="tabular-nums font-mono font-bold text-[#111827]">
                  {lastLatencyMs !== null ? `${lastLatencyMs} ms` : "—"}
                </dd>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <dt className="text-[#4B5563]">Current Sequence (seq)</dt>
                <dd className="tabular-nums font-mono font-bold text-[#111827]">
                  {lastSeq}
                </dd>
              </div>
              <div className="flex justify-between px-3.5 py-2.5">
                <dt className="text-[#4B5563]">Reconnects / Replayed Balls</dt>
                <dd className="tabular-nums font-mono font-bold text-[#111827]">
                  {reconnectCount} / {replayedCount}
                </dd>
              </div>
            </dl>
          </section>

          {/* 3. AI Grounding Proof */}
          <section className="border border-[#E5E7EB] bg-white">
            <div className="flex items-center gap-1.5 border-b border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2 font-bold uppercase tracking-wider text-[#111827]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#006B54]" />
              AI Grounding Proof
            </div>
            {!groundingProof ? (
              <p className="px-3.5 py-4 text-[12px] text-[#6B7280]">
                Ask any question inside <strong>Ask Match</strong> to inspect its
                verified Postgres source tables, answerability decision, and
                provider here.
              </p>
            ) : (
              <div className="space-y-2.5 px-3.5 py-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                    Question
                  </span>
                  <p className="mt-0.5 font-semibold text-[#111827]">
                    {groundingProof.question}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                    Response
                  </span>
                  <p className="mt-0.5 text-[#4B5563]">{groundingProof.answer}</p>
                </div>
                <div className="flex flex-wrap gap-2 border-t border-[#E5E7EB] pt-2 text-[11px]">
                  <span
                    className={`rounded px-2 py-0.5 font-bold ${
                      groundingProof.answerable
                        ? "bg-[#ECFDF5] text-[#006B54]"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    answerable: {String(groundingProof.answerable)}
                  </span>
                  <span className="rounded bg-[#F3F4F6] px-2 py-0.5 font-mono font-semibold text-[#111827]">
                    provider: {groundingProof.provider}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                    Verified MatchFactSheet Sources
                  </span>
                  <pre className="mt-1 overflow-x-auto rounded border border-[#E5E7EB] bg-[#F8FAFC] p-2 font-mono text-[11px] text-[#111827]">
                    {JSON.stringify(groundingProof.sources, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
