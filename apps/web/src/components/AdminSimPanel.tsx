"use client";

import { useState } from "react";
import { Shield, Play, Pause, RotateCcw, FastForward } from "lucide-react";
import { api, ApiError } from "@/lib/api";

interface AdminSimPanelProps {
  matchId: string;
  token: string;
}

export function AdminSimPanel({ matchId, token }: AdminSimPanelProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function trigger(
    action:
      | "step"
      | "pause"
      | "resume"
      | "reset"
      | "wicket"
      | "six"
      | "four"
      | "wide"
      | "noball"
  ) {
    setBusy(true);
    setNote(null);
    try {
      await api.simulate(matchId, action, token);
      setNote(`Executed: ${action}`);
    } catch (err) {
      setNote(
        err instanceof ApiError ? err.message : "Simulation command failed"
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border border-[#E5E7EB] border-l-[3px] border-l-[#006B54] bg-white px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#111827]">
          <Shield className="h-3.5 w-3.5 text-[#006B54]" />
          Admin Match Controls
        </div>
        {note && <span className="text-[11px] font-medium text-[#006B54]">{note}</span>}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[
          { action: "step" as const, label: "Next Ball", icon: FastForward },
          { action: "six" as const, label: "Six" },
          { action: "four" as const, label: "Four" },
          { action: "wicket" as const, label: "Wicket" },
          { action: "wide" as const, label: "Wide" },
          { action: "noball" as const, label: "No Ball" },
          { action: "pause" as const, label: "Pause", icon: Pause },
          { action: "resume" as const, label: "Resume", icon: Play },
          { action: "reset" as const, label: "New Cycle", icon: RotateCcw },
        ].map((btn) => (
          <button
            key={btn.action}
            type="button"
            disabled={busy}
            onClick={() => void trigger(btn.action)}
            className="inline-flex items-center gap-1 rounded border border-[#D1D5DB] bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-semibold text-[#111827] transition hover:border-[#006B54] hover:text-[#006B54] disabled:opacity-50"
          >
            {btn.icon && <btn.icon className="h-3 w-3" />}
            {btn.label}
          </button>
        ))}
      </div>
    </div>
  );
}
