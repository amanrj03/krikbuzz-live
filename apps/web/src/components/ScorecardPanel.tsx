"use client";

import { useEffect, useState } from "react";
import { getTeamLineup, type InningsScorecardDTO, type MatchDTO } from "@krikbuzz/shared";
import type { ScorecardData } from "@/lib/api";

interface ScorecardPanelProps {
  match: MatchDTO;
  scorecard: ScorecardData | null;
}

function getInitials(name: string): string {
  const parts = name
    .replace(/\./g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function BatIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0 text-[#006B54]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11.6 2.1l2.3 2.3-6.6 6.6-2.3-2.3 6.6-6.6z"
        fill="currentColor"
      />
      <path
        d="M5.1 9.5L2.4 12.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CricketBallIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-3.5 w-3.5 shrink-0 text-[#DC2626]"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6" fill="currentColor" />
      <path
        d="M4.2 5.2c2.2 1.8 4.8 4.4 7.6 5.6"
        stroke="#FFFFFF"
        strokeWidth="1"
        strokeDasharray="1.5 1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function EmptyInningsIllustration() {
  return (
    <svg
      viewBox="0 0 120 72"
      className="mx-auto h-16 w-28 text-[#9CA3AF]"
      fill="none"
      aria-hidden="true"
    >
      {/* Left flip card */}
      <rect
        x="8"
        y="10"
        width="44"
        height="52"
        rx="6"
        fill="#F3F4F6"
        stroke="#D1D5DB"
        strokeWidth="1.5"
      />
      <line x1="8" y1="36" x2="52" y2="36" stroke="#D1D5DB" strokeWidth="1" />
      <text
        x="30"
        y="45"
        textAnchor="middle"
        fontSize="22"
        fontWeight="800"
        fill="#9CA3AF"
        fontFamily="ui-monospace, monospace"
      >
        00
      </text>
      {/* Dash separator */}
      <rect x="56" y="34" width="8" height="4" rx="2" fill="#D1D5DB" />
      {/* Right flip card */}
      <rect
        x="68"
        y="10"
        width="44"
        height="52"
        rx="6"
        fill="#F3F4F6"
        stroke="#D1D5DB"
        strokeWidth="1.5"
      />
      <line x1="68" y1="36" x2="112" y2="36" stroke="#D1D5DB" strokeWidth="1" />
      <text
        x="90"
        y="45"
        textAnchor="middle"
        fontSize="22"
        fontWeight="800"
        fill="#9CA3AF"
        fontFamily="ui-monospace, monospace"
      >
        00
      </text>
    </svg>
  );
}

function buildFallbackInnings(match: MatchDTO): InningsScorecardDTO[] {
  return [
    {
      innings: 1,
      team: match.teamA,
      teamShort: match.teamAShort,
      bowlingTeam: match.teamB,
      hasStarted: false,
      isLive: match.currentInnings === 1,
      isComplete: match.currentInnings === 2,
      playingXI: getTeamLineup(match.teamA).batters,
      batting: [],
      yetToBat: getTeamLineup(match.teamA).batters,
      extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      total: { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 },
      bowling: [],
      fallOfWickets: [],
      partnerships: [],
    },
    {
      innings: 2,
      team: match.teamB,
      teamShort: match.teamBShort,
      bowlingTeam: match.teamA,
      hasStarted: false,
      isLive: match.currentInnings === 2,
      isComplete: false,
      playingXI: getTeamLineup(match.teamB).batters,
      batting: [],
      yetToBat: getTeamLineup(match.teamB).batters,
      extras: { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 },
      total: { runs: 0, wickets: 0, legalBalls: 0, overs: "0.0", runRate: 0 },
      bowling: [],
      fallOfWickets: [],
      partnerships: [],
    },
  ];
}

export function ScorecardPanel({ match, scorecard }: ScorecardPanelProps) {
  const inningsList: InningsScorecardDTO[] =
    scorecard?.inningsScorecards && scorecard.inningsScorecards.length === 2
      ? scorecard.inningsScorecards
      : buildFallbackInnings(match);

  // Default to the currently live innings when opening Scorecard or starting a new match cycle
  const [selectedInnings, setSelectedInnings] = useState<number>(
    match.currentInnings === 2 ? 2 : 1
  );

  useEffect(() => {
    setSelectedInnings(match.currentInnings === 2 ? 2 : 1);
  }, [match.cycleNumber]);

  const activeCard =
    inningsList.find((c) => c.innings === selectedInnings) ?? inningsList[0];

  return (
    <div className="space-y-4">
      {/* A. Two-Team Innings Pill Toggle Switcher (Always Visible) */}
      <div
        className="flex flex-wrap items-center gap-2 border border-[#E5E7EB] bg-white px-4 py-3"
        role="tablist"
        aria-label="Select team innings scorecard"
      >
        {inningsList.map((card) => {
          const isSelected = card.innings === activeCard.innings;
          const label = card.hasStarted
            ? `${card.teamShort} ${card.total.runs}/${card.total.wickets} (${card.total.overs})`
            : card.teamShort;
          return (
            <button
              key={card.innings}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedInnings(card.innings)}
              className={`tabular-nums rounded-full border px-4 py-1.5 text-xs font-bold transition ${
                isSelected
                  ? "border-[#006B54] bg-[#006B54] text-white"
                  : "border-[#D1D5DB] bg-white text-[#111827] hover:border-[#006B54] hover:text-[#006B54]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* B. Empty State — Selected Team Has Not Batted Yet */}
      {!activeCard.hasStarted ? (
        <div className="border border-[#E5E7EB] bg-white">
          <div className="px-6 py-10 text-center">
            <EmptyInningsIllustration />
            <p className="mt-3 text-sm font-semibold text-[#4B5563]">
              Innings has not started yet.
            </p>
          </div>

          <div className="border-t border-[#E5E7EB]">
            <div className="border-b border-[#E5E7EB] bg-[#F3F4F6] px-4 py-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#111827]">
                Playing XI · {activeCard.team}
              </h3>
            </div>
            <div className="grid grid-cols-1 divide-y divide-[#E5E7EB] sm:grid-cols-2 sm:divide-y-0">
              {activeCard.playingXI.map((player, idx) => (
                <div
                  key={player}
                  className="flex items-center gap-3 border-b border-[#E5E7EB] px-4 py-2.5 last:border-b-0 sm:odd:border-r"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F3F4F6] text-[10px] font-bold text-[#4B5563] ring-1 ring-[#E5E7EB]">
                    {getInitials(player)}
                  </span>
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-[#111827]">
                      {player}
                    </span>
                    <span className="block text-[10px] text-[#6B7280]">
                      #{idx + 1}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* C. Active / Completed Innings — All 4 Editorial Sections */
        <div className="space-y-4">
          {/* 1. BATTING (Strict First-Appearance Order) */}
          <section className="overflow-hidden border border-[#E5E7EB] bg-white">
            <div className="border-b border-[#E5E7EB] bg-[#F3F4F6] px-4 py-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#111827]">
                Batting · {activeCard.team}
              </h3>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-xs">
                <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                  <tr>
                    <th className="px-3 py-2 sm:px-4">Batter</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">R</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">B</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">4s</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">6s</th>
                    <th className="px-3 py-2 text-right sm:px-4">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {activeCard.batting.map((b) => (
                    <tr key={b.name} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2.5 sm:px-4">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              b.isAtCrease ? "text-[#006B54]" : "text-[#111827]"
                            }`}
                          >
                            {b.name}
                          </span>
                          {b.isAtCrease && <BatIcon />}
                        </div>
                      </td>
                      <td
                        className={`max-w-[140px] truncate px-2 py-2.5 text-[11px] ${
                          b.isAtCrease
                            ? "font-semibold text-[#006B54]"
                            : "text-[#4B5563]"
                        }`}
                        title={b.status}
                      >
                        {b.status}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right font-bold text-[#111827] sm:px-2">
                        {b.runs}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right text-[#4B5563] sm:px-2">
                        {b.balls}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right text-[#4B5563] sm:px-2">
                        {b.fours}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right text-[#4B5563] sm:px-2">
                        {b.sixes}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-medium text-[#111827] sm:px-4">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Extras & Total Summary Rows */}
            <div className="divide-y divide-[#E5E7EB] border-t border-[#E5E7EB] text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="font-semibold text-[#111827]">Extras:</span>
                <span className="tabular-nums text-[#4B5563]">
                  <strong className="text-[#111827]">
                    {activeCard.extras.total}
                  </strong>{" "}
                  (b {activeCard.extras.byes}, lb {activeCard.extras.legByes}, w{" "}
                  {activeCard.extras.wides}, nb {activeCard.extras.noBalls})
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] px-4 py-2.5">
                <span className="font-bold text-[#111827]">Total:</span>
                <span className="tabular-nums font-bold text-[#111827]">
                  {activeCard.total.runs}/{activeCard.total.wickets}{" "}
                  <span className="font-medium text-[#4B5563]">
                    ({activeCard.total.overs} ov, RR{" "}
                    {activeCard.total.runRate.toFixed(2)})
                  </span>
                </span>
              </div>
            </div>

            {/* YET TO BAT Block */}
            {activeCard.yetToBat.length > 0 && (
              <div className="border-t border-[#E5E7EB] px-4 py-3">
                <h4 className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                  Yet to Bat
                </h4>
                <p className="text-xs leading-relaxed text-[#111827]">
                  {activeCard.yetToBat.join(", ")}
                </p>
              </div>
            )}
          </section>

          {/* 2. BOWLING */}
          <section className="overflow-hidden border border-[#E5E7EB] bg-white">
            <div className="border-b border-[#E5E7EB] bg-[#F3F4F6] px-4 py-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#111827]">
                Bowling · {activeCard.bowlingTeam}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[340px] text-left text-xs">
                <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                  <tr>
                    <th className="px-3 py-2 sm:px-4">Bowler</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">O</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">M</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">R</th>
                    <th className="px-1.5 py-2 text-right sm:px-2">W</th>
                    <th className="px-3 py-2 text-right sm:px-4">ER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {activeCard.bowling.map((b) => (
                    <tr key={b.name} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-2.5 sm:px-4">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              b.isActive ? "text-[#006B54]" : "text-[#111827]"
                            }`}
                          >
                            {b.name}
                          </span>
                          {b.isActive && <CricketBallIcon />}
                        </div>
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right text-[#4B5563] sm:px-2">
                        {b.overs}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right text-[#4B5563] sm:px-2">
                        {b.maidens}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right text-[#4B5563] sm:px-2">
                        {b.runs}
                      </td>
                      <td className="tabular-nums px-1.5 py-2.5 text-right font-bold text-[#DC2626] sm:px-2">
                        {b.wickets}
                      </td>
                      <td className="tabular-nums px-3 py-2.5 text-right font-medium text-[#111827] sm:px-4">
                        {b.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3. FALL OF WICKETS */}
          <section className="overflow-hidden border border-[#E5E7EB] bg-white">
            <div className="border-b border-[#E5E7EB] bg-[#F3F4F6] px-4 py-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#111827]">
                Fall of Wickets
              </h3>
            </div>
            {activeCard.fallOfWickets.length === 0 ? (
              <p className="px-4 py-4 text-xs text-[#6B7280]">
                No wickets fallen yet.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                  <tr>
                    <th className="px-4 py-2">Batter</th>
                    <th className="px-2 py-2 text-center">Score</th>
                    <th className="px-4 py-2 text-right">Overs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {activeCard.fallOfWickets.map((fow) => (
                    <tr key={`${fow.wicketNumber}-${fow.batter}`}>
                      <td className="px-4 py-2.5 font-semibold text-[#111827]">
                        {fow.batter}
                      </td>
                      <td className="tabular-nums px-2 py-2.5 text-center font-bold text-[#111827]">
                        {fow.score}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right text-[#4B5563]">
                        {fow.overs}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {/* 4. PARTNERSHIP (Dual-Color Proportional Split Bars) */}
          <section className="overflow-hidden border border-[#E5E7EB] bg-white">
            <div className="border-b border-[#E5E7EB] bg-[#F3F4F6] px-4 py-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#111827]">
                Partnership
              </h3>
            </div>
            {activeCard.partnerships.length === 0 ? (
              <p className="px-4 py-4 text-xs text-[#6B7280]">
                No partnerships recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[#E5E7EB]">
                <div className="flex items-center justify-between px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                  <span>Batter 1</span>
                  <span>Batter 2</span>
                </div>
                {activeCard.partnerships.map((p) => {
                  const batSum = p.batter1Runs + p.batter2Runs;
                  const b1Pct =
                    batSum > 0 ? Math.round((p.batter1Runs / batSum) * 100) : 50;
                  const b2Pct = 100 - b1Pct;
                  return (
                    <div
                      key={`${p.wicketNumber}-${p.batter1}-${p.batter2}`}
                      className="grid grid-cols-[minmax(0,1fr)_104px_minmax(0,1fr)] items-center gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_150px_minmax(0,1fr)] sm:gap-3 sm:px-4"
                    >
                      {/* Batter 1 (Left) */}
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-[#111827]">
                          {p.batter1}
                        </span>
                        <span className="tabular-nums block text-[11px] text-[#4B5563]">
                          {p.batter1Runs} ({p.batter1Balls})
                          {p.batter1NotOut ? "*" : ""}
                        </span>
                      </div>

                      {/* Center Total + Dual-Color Bar */}
                      <div className="text-center">
                        <span className="tabular-nums block text-xs font-bold text-[#D97706]">
                          {p.totalRuns} ({p.totalBalls})
                          {p.isUnbroken ? "*" : ""}
                        </span>
                        <div className="mt-1 flex h-2 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                          <div
                            className="bg-[#16A34A] transition-all duration-300"
                            style={{ width: `${b1Pct}%` }}
                          />
                          <div
                            className="bg-[#DC2626] transition-all duration-300"
                            style={{ width: `${b2Pct}%` }}
                          />
                        </div>
                      </div>

                      {/* Batter 2 (Right) */}
                      <div className="min-w-0 text-right">
                        <span className="block truncate text-xs font-semibold text-[#111827]">
                          {p.batter2}
                        </span>
                        <span className="tabular-nums block text-[11px] text-[#4B5563]">
                          {p.batter2Runs} ({p.batter2Balls})
                          {p.batter2NotOut ? "*" : ""}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
