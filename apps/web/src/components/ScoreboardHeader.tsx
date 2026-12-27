"use client";

import type { BallEventDTO, MatchDTO, UserDTO } from "@krikbuzz/shared";
import {
  Bell,
  BellOff,
  Mic,
  WifiOff,
  RefreshCw,
  LogIn,
  LogOut,
  Shield,
} from "lucide-react";
import type { ConnectionState } from "@/hooks/useMatchSocket";
import type { ScorecardData } from "@/lib/api";

export interface BroadcastEventBanner {
  id: number;
  kind: "wicket" | "four" | "six";
  label: string;
  detail: string;
}

interface ScoreboardHeaderProps {
  match: MatchDTO;
  scorecard: ScorecardData | null;
  recentBalls: BallEventDTO[];
  connectionStatus: ConnectionState;
  wicketFlash: boolean;
  scorePop: boolean;
  eventBanner: BroadcastEventBanner | null;
  isOfflineCached: boolean;
  notificationsEnabled: boolean;
  onToggleNotifications: () => void;
  onOpenAsk: () => void;
  user: UserDTO | null;
  onOpenAuth: () => void;
  onLogout: () => void;
}

function ballPillStyle(ball: BallEventDTO): { label: string; cls: string } {
  if (ball.isWicket) {
    return {
      label: "W",
      cls: "bg-[#DC2626] text-white font-bold border border-[#FCA5A5]/40",
    };
  }
  if (ball.runsBatter === 6) {
    return {
      label: "6",
      cls: "bg-[#7C3AED] text-white font-bold border border-[#C4B5FD]/40",
    };
  }
  if (ball.runsBatter === 4) {
    return {
      label: "4",
      cls: "bg-[#2563EB] text-white font-bold border border-[#93C5FD]/40",
    };
  }
  if (ball.extraType === "wide") {
    return {
      label: ball.totalRuns > 1 ? `${ball.totalRuns}wd` : "wd",
      cls: "bg-[#F3F4F6] text-[#1F2937] font-semibold border border-[#E5E7EB]",
    };
  }
  if (ball.extraType === "noball") {
    return {
      label: ball.totalRuns > 1 ? `${ball.totalRuns}nb` : "nb",
      cls: "bg-[#F3F4F6] text-[#1F2937] font-semibold border border-[#E5E7EB]",
    };
  }
  if (ball.extraType === "bye" || ball.extraType === "legbye") {
    return {
      label: `${ball.totalRuns}${ball.extraType === "bye" ? "b" : "lb"}`,
      cls: "bg-[#F3F4F6] text-[#1F2937] font-medium border border-[#E5E7EB]",
    };
  }
  return {
    label: String(ball.totalRuns),
    cls:
      ball.totalRuns === 0
        ? "bg-[#F3F4F6] text-[#4B5563] font-medium border border-[#E5E7EB]"
        : "bg-[#F3F4F6] text-[#1F2937] font-semibold border border-[#E5E7EB]",
  };
}

export function ScoreboardHeader({
  match,
  scorecard,
  recentBalls,
  connectionStatus,
  wicketFlash,
  scorePop,
  eventBanner,
  isOfflineCached,
  notificationsEnabled,
  onToggleNotifications,
  onOpenAsk,
  user,
  onOpenAuth,
  onLogout,
}: ScoreboardHeaderProps) {
  const shortBat =
    match.battingTeam === match.teamA ? match.teamAShort : match.teamBShort;
  const shortBowl =
    match.bowlingTeam === match.teamA ? match.teamAShort : match.teamBShort;

  // Strictly show 1st-innings summary and target/RRR ONLY during 2nd innings
  const showSecondInningsContext = match.currentInnings === 2;
  const firstInnings = showSecondInningsContext ? match.firstInningsScore : null;
  const targetRuns = showSecondInningsContext ? match.targetRuns : null;
  const requiredRunRate = showSecondInningsContext ? match.requiredRunRate : null;

  // Look up active batters & current bowler stats from scorecard for current innings
  const findBatter = (name: string | null) => {
    if (!name || !scorecard) return null;
    return (
      scorecard.batting.find(
        (b) => b.name === name && b.innings === match.currentInnings
      ) ?? null
    );
  };
  const findBowler = (name: string | null) => {
    if (!name || !scorecard) return null;
    return (
      scorecard.bowling.find(
        (b) => b.name === name && b.innings === match.currentInnings
      ) ?? null
    );
  };

  const strikerStats = findBatter(match.striker);
  const nonStrikerStats = findBatter(match.nonStriker);
  const bowlerStats = findBowler(match.bowler);

  // Group recent balls cleanly by (innings, over) for the `|` separator ticker
  const visibleBalls = recentBalls
    .filter((b) => b.cycleNumber === match.cycleNumber)
    .slice(-14);

  const groupedOvers: Array<{ key: string; over: number; balls: BallEventDTO[] }> = [];
  for (const b of visibleBalls) {
    const key = `${b.innings}:${b.over}`;
    const last = groupedOvers[groupedOvers.length - 1];
    if (last && last.key === key) {
      last.balls.push(b);
    } else {
      groupedOvers.push({ key, over: b.over, balls: [b] });
    }
  }

  return (
    <header
      className={`bg-[#006B54] text-white transition-colors duration-300 ${
        wicketFlash ? "ring-2 ring-inset ring-[#DC2626]" : ""
      }`}
    >
      {/* Top Brand Bar */}
      <div className="border-b border-white/10 bg-[#004D3C]/55">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-white text-xs font-black tracking-tight text-[#006B54]">
              KL
            </span>
            <div className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-bold tracking-tight text-white">
                Krikbuzz Live
              </span>
              <span className="hidden truncate text-[11px] text-emerald-100/80 sm:block">
                {match.title}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Clean connection pill (no debug ms clutter) */}
            {isOfflineCached || connectionStatus === "offline" ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200 ring-1 ring-amber-300/40"
                aria-live="polite"
              >
                <WifiOff className="h-3 w-3" />
                Offline · Cached
              </span>
            ) : connectionStatus === "reconnecting" ? (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white"
                aria-live="polite"
              >
                <RefreshCw className="h-3 w-3 animate-spin" />
                Syncing
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white ring-1 ring-white/20"
                aria-live="polite"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#00E676]" />
                LIVE
              </span>
            )}

            {/* Wicket Alerts Bell */}
            <button
              type="button"
              onClick={onToggleNotifications}
              aria-label={
                notificationsEnabled ? "Disable wicket alerts" : "Enable wicket alerts"
              }
              title={
                notificationsEnabled ? "Wicket alerts enabled" : "Enable wicket alerts"
              }
              className={`inline-flex h-8 w-8 items-center justify-center rounded border transition ${
                notificationsEnabled
                  ? "border-[#00E676]/60 bg-[#00E676]/20 text-white"
                  : "border-white/20 bg-white/10 text-emerald-50 hover:bg-white/20"
              }`}
            >
              {notificationsEnabled ? (
                <Bell className="h-4 w-4" />
              ) : (
                <BellOff className="h-4 w-4" />
              )}
            </button>

            {/* Ask Match (clean Mic icon, no sparkles) */}
            <button
              type="button"
              onClick={onOpenAsk}
              className="inline-flex h-8 items-center gap-1.5 rounded border border-white/25 bg-white/10 px-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              <Mic className="h-3.5 w-3.5 text-[#00E676]" />
              <span className="hidden sm:inline">Ask Match</span>
            </button>

            {/* Sign In / User */}
            {user ? (
              <button
                type="button"
                onClick={onLogout}
                title={`Signed in as ${user.name} (${user.role}) — click to sign out`}
                className="inline-flex h-8 items-center gap-1.5 rounded border border-white/25 bg-black/20 px-2.5 text-xs font-medium text-white transition hover:bg-black/30"
              >
                {user.role === "admin" && (
                  <Shield className="h-3.5 w-3.5 text-amber-300" />
                )}
                <span className="max-w-[76px] truncate">{user.name}</span>
                <LogOut className="h-3.5 w-3.5 text-emerald-100/80" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex h-8 items-center gap-1.5 rounded bg-white px-3 text-xs font-bold text-[#006B54] transition hover:bg-emerald-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Broadcast Score Strip */}
      <div className="mx-auto max-w-6xl px-4 py-4">
        {/* Sleek 1.8s Broadcast Event Callout Banner */}
        {eventBanner && (
          <div
            key={eventBanner.id}
            role="status"
            aria-live="assertive"
            className={`animate-event-banner mb-3 flex items-center justify-between rounded px-3.5 py-2 text-white shadow-sm ${
              eventBanner.kind === "wicket"
                ? "bg-[#DC2626]"
                : eventBanner.kind === "six"
                  ? "bg-[#7C3AED]"
                  : "bg-[#2563EB]"
            }`}
          >
            <span className="text-sm font-black uppercase tracking-wider">
              {eventBanner.label}
            </span>
            <span className="truncate pl-3 text-xs font-semibold text-white/95">
              {eventBanner.detail}
            </span>
          </div>
        )}
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          {/* Left: Hero Score */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-6 min-w-[40px] items-center justify-center rounded bg-white px-1.5 text-[11px] font-extrabold tracking-wide text-[#006B54]">
                {shortBat}
              </span>
              <span className="text-sm font-semibold text-white">
                {match.battingTeam}
              </span>
              {firstInnings && (
                <span className="rounded bg-black/20 px-2 py-0.5 text-[11px] font-medium text-emerald-100">
                  {shortBowl} 1st: <strong className="tabular-nums text-white">{firstInnings.runs}/{firstInnings.wickets}</strong> ({firstInnings.overs})
                </span>
              )}
            </div>

            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span
                className={`tabular-nums text-4xl font-extrabold tracking-tight text-white sm:text-[42px] sm:leading-none ${
                  scorePop ? "animate-score-pop" : ""
                }`}
                aria-label={`Score ${match.runs} for ${match.wickets}`}
              >
                {match.runs}/{match.wickets}
              </span>
              <span className="tabular-nums text-sm font-medium text-emerald-100">
                ({match.overs} / {match.oversPerInnings} ov)
              </span>
              <span className="tabular-nums text-xs font-medium text-emerald-100/90">
                CRR <strong className="text-white">{(match.runRate ?? 0).toFixed(2)}</strong>
              </span>
              {targetRuns !== null && (
                <span className="tabular-nums text-xs font-medium text-emerald-100/90">
                  Target <strong className="text-white">{targetRuns}</strong>
                </span>
              )}
              {requiredRunRate !== null && (
                <span className="tabular-nums text-xs font-medium text-emerald-100/90">
                  RRR <strong className="text-white">{(requiredRunRate ?? 0).toFixed(2)}</strong>
                </span>
              )}
            </div>

            <p className="mt-1.5 text-xs font-medium text-[#A7F3D0]">
              {match.statusText}
            </p>
          </div>

          {/* Right: CREX-style Live Mini-Table */}
          <div className="w-full shrink-0 rounded-md border border-white/15 bg-black/20 md:w-[310px]">
            <table className="w-full table-fixed text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[10px] font-semibold uppercase tracking-wider text-emerald-100/75">
                  <th className="px-3 py-1.5 text-left">Batter</th>
                  <th className="w-20 px-3 py-1.5 text-right">R (B)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                <tr>
                  <td className="truncate px-3 py-1.5 font-semibold text-white">
                    {match.striker || "—"}
                    {match.striker && (
                      <span className="ml-0.5 text-[#00E676]">*</span>
                    )}
                  </td>
                  <td className="tabular-nums px-3 py-1.5 text-right font-semibold text-white">
                    {strikerStats
                      ? `${strikerStats.runs} (${strikerStats.balls})`
                      : "0 (0)"}
                  </td>
                </tr>
                <tr>
                  <td className="truncate px-3 py-1.5 text-emerald-50/90">
                    {match.nonStriker || "—"}
                  </td>
                  <td className="tabular-nums px-3 py-1.5 text-right text-emerald-50/90">
                    {nonStrikerStats
                      ? `${nonStrikerStats.runs} (${nonStrikerStats.balls})`
                      : "0 (0)"}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t border-white/15 bg-black/15">
                  <td className="truncate px-3 py-1.5 text-[11px] font-medium text-emerald-100">
                    <span className="mr-1.5 text-[10px] uppercase tracking-wider text-emerald-200/70">
                      Bowl
                    </span>
                    <span className="font-semibold text-white">
                      {match.bowler || "—"}
                    </span>
                  </td>
                  <td className="tabular-nums px-3 py-1.5 text-right text-[11px] font-semibold text-white">
                    {bowlerStats
                      ? `${bowlerStats.overs}-${bowlerStats.runs}-${bowlerStats.wickets}`
                      : "0.0-0-0"}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Recent Balls Ticker grouped by over with `|` separator */}
        <div className="mt-3.5 flex items-center gap-2.5 border-t border-white/15 pt-2.5">
          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-emerald-100/80">
            Recent
          </span>
          <div className="header-scroll flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
            {groupedOvers.length === 0 ? (
              <span className="text-xs text-emerald-100/75">
                Waiting for the first delivery…
              </span>
            ) : (
              groupedOvers.map((group, groupIdx) => (
                <div key={group.key} className="flex shrink-0 items-center gap-1.5">
                  {groupIdx > 0 && (
                    <span
                      className="px-0.5 text-sm font-light text-white/40"
                      aria-hidden="true"
                    >
                      |
                    </span>
                  )}
                  <span className="mr-0.5 text-[10px] font-semibold text-emerald-200/80">
                    Ov {group.over}
                  </span>
                  {group.balls.map((b) => {
                    const pill = ballPillStyle(b);
                    return (
                      <span
                        key={b.seq}
                        title={`${b.overLabel}: ${b.bowler} to ${b.striker}`}
                        className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 text-[11px] leading-none tabular-nums ${pill.cls}`}
                      >
                        {pill.label}
                      </span>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
