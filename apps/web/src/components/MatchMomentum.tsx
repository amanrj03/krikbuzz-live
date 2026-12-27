"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import type { BallEventDTO, MatchDTO } from "@krikbuzz/shared";

interface MatchMomentumProps {
  match: MatchDTO;
  balls: BallEventDTO[];
}

type ChartMode = "worm" | "bars";

interface WormPoint {
  seq: number;
  innings: 1 | 2;
  teamShort: string;
  overLegal: number; // scoreLegalBalls / 6
  overLabel: string;
  scoreRuns: number;
  scoreWickets: number;
  deliveryRuns: number;
  extraType: string;
  isWicket: boolean;
  dismissalLabel: string | null;
}

interface HoveredTip {
  point: WormPoint;
  pxX: number;
  pxY: number;
}

/**
 * Deterministic 2nd-innings win probability strictly from runsNeeded, ballsRemaining, and wicketsInHand.
 */
function computeWinProbability(match: MatchDTO): {
  chasingPct: number;
  defendingPct: number;
  runsNeeded: number;
  ballsRemaining: number;
  wicketsInHand: number;
} | null {
  if (match.currentInnings !== 2 || match.targetRuns === null) return null;

  const totalBalls = match.oversPerInnings * 6;
  const runsNeeded = Math.max(0, match.targetRuns - match.runs);
  const ballsRemaining = Math.max(0, totalBalls - match.legalBalls);
  const wicketsInHand = Math.max(0, 10 - match.wickets);

  if (runsNeeded <= 0) {
    return { chasingPct: 100, defendingPct: 0, runsNeeded: 0, ballsRemaining, wicketsInHand };
  }
  if (ballsRemaining <= 0 || wicketsInHand <= 0) {
    return { chasingPct: 0, defendingPct: 100, runsNeeded, ballsRemaining, wicketsInHand };
  }

  const rrr = (runsNeeded / ballsRemaining) * 6;
  const parRate = 9.0 + (wicketsInHand - 5) * 0.65;
  const pressure = parRate - rrr;
  const raw = 1 / (1 + Math.exp(-0.36 * pressure));
  const chasingPct = Math.max(2, Math.min(98, Math.round(raw * 100)));
  return {
    chasingPct,
    defendingPct: 100 - chasingPct,
    runsNeeded,
    ballsRemaining,
    wicketsInHand,
  };
}

/**
 * Computes nice round Y-axis ticks (step = 10, 20, 25, or 50) so both 5-over and 20-over matches look balanced.
 */
function computeYScale(maxRaw: number): { yMax: number; ticks: number[] } {
  const targetMax = Math.max(40, maxRaw);
  const stepOptions = [10, 20, 25, 50, 100];
  let step = 10;
  for (const candidate of stepOptions) {
    if (Math.ceil(targetMax / candidate) <= 5) {
      step = candidate;
      break;
    }
  }
  const yMax = Math.ceil(targetMax / step) * step;
  const ticks: number[] = [];
  for (let v = step; v <= yMax; v += step) {
    ticks.push(v);
  }
  return { yMax, ticks };
}

function formatDismissal(b: BallEventDTO): string | null {
  if (!b.isWicket) return null;
  const batter = b.dismissedBatter || b.striker;
  switch (b.wicketType) {
    case "bowled":
      return `W · ${batter} b ${b.bowler}`;
    case "caught":
      return `W · ${batter} c (sub) b ${b.bowler}`;
    case "lbw":
      return `W · ${batter} lbw b ${b.bowler}`;
    case "stumped":
      return `W · ${batter} st wk b ${b.bowler}`;
    case "run_out":
      return `W · ${batter} run out`;
    default:
      return `W · ${batter} out`;
  }
}

export function MatchMomentum({ match, balls }: MatchMomentumProps) {
  const [mode, setMode] = useState<ChartMode>("worm");
  const [expanded, setExpanded] = useState(true);
  const [hovered, setHovered] = useState<HoveredTip | null>(null);

  const svgContainerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(520);

  // Measure container width so responsive SVG stays razor sharp with zero clipping on 390px mobile
  useEffect(() => {
    const el = svgContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 120) setContainerWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, expanded]);

  // Clear tooltip on new cycle
  useEffect(() => {
    setHovered(null);
  }, [match.cycleNumber]);

  const cycleBalls = useMemo(
    () =>
      balls
        .filter((b) => b.cycleNumber === match.cycleNumber)
        .sort((a, b) => a.seq - b.seq),
    [balls, match.cycleNumber]
  );

  // Full ball-by-ball curves for Innings 1 and Innings 2
  const { inn1Points, inn2Points, maxScore } = useMemo(() => {
    const p1: WormPoint[] = [];
    const p2: WormPoint[] = [];
    let peak = match.targetRuns ?? 0;

    for (const b of cycleBalls) {
      if (b.score.runs > peak) peak = b.score.runs;
      const point: WormPoint = {
        seq: b.seq,
        innings: b.innings === 2 ? 2 : 1,
        teamShort: b.innings === 2 ? match.teamBShort : match.teamAShort,
        overLegal: b.score.legalBalls / 6,
        overLabel: b.overLabel,
        scoreRuns: b.score.runs,
        scoreWickets: b.score.wickets,
        deliveryRuns: b.totalRuns,
        extraType: b.extraType,
        isWicket: b.isWicket,
        dismissalLabel: formatDismissal(b),
      };
      if (b.innings === 1) p1.push(point);
      else if (b.innings === 2) p2.push(point);
    }

    if (match.runs > peak) peak = match.runs;
    return { inn1Points: p1, inn2Points: p2, maxScore: peak };
  }, [cycleBalls, match.runs, match.targetRuns, match.teamAShort, match.teamBShort]);

  // Manhattan bar data (active innings)
  const overData = useMemo(() => {
    const totalOvers = match.oversPerInnings;
    const map = new Map<number, { over: number; runs: number; wickets: number; hasData: boolean }>();
    for (let ov = 1; ov <= totalOvers; ov++) {
      map.set(ov, { over: ov, runs: 0, wickets: 0, hasData: false });
    }
    for (const b of cycleBalls) {
      if (b.innings === match.currentInnings) {
        const entry = map.get(b.over);
        if (entry) {
          entry.runs += b.totalRuns;
          if (b.isWicket) entry.wickets += 1;
          entry.hasData = true;
        }
      }
    }
    return Array.from(map.values());
  }, [cycleBalls, match.currentInnings, match.oversPerInnings]);

  const winProb = useMemo(() => computeWinProbability(match), [match]);

  // Colors matching the spec
  const team1Color = "#2563EB"; // Broadcast Blue
  const team2Color = match.currentInnings === 2 ? "#006B54" : "#475569"; // Emerald when chasing, slate otherwise

  const shortBat =
    match.battingTeam === match.teamA ? match.teamAShort : match.teamBShort;
  const shortBowl =
    match.bowlingTeam === match.teamA ? match.teamAShort : match.teamBShort;

  // Worm SVG geometry
  const svgWidth = Math.max(280, containerWidth);
  const svgHeight = svgWidth < 400 ? 190 : 210;
  const padLeft = 36;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 34;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const { yMax, ticks: yTicks } = computeYScale(maxScore);
  const maxOvers = Math.max(1, match.oversPerInnings);
  const xStep = maxOvers >= 15 ? 5 : 1;
  const xTicks: number[] = [];
  for (let ov = 0; ov <= maxOvers; ov += xStep) xTicks.push(ov);
  if (xTicks[xTicks.length - 1] !== maxOvers) xTicks.push(maxOvers);

  const toX = (overVal: number) =>
    padLeft + (Math.min(maxOvers, Math.max(0, overVal)) / maxOvers) * plotW;
  const toY = (runs: number) =>
    padTop + plotH - (Math.min(yMax, Math.max(0, runs)) / yMax) * plotH;

  const buildPath = (pts: WormPoint[]) => {
    if (pts.length === 0) return "";
    let d = `M ${toX(0).toFixed(2)} ${toY(0).toFixed(2)}`;
    for (const p of pts) {
      d += ` L ${toX(p.overLegal).toFixed(2)} ${toY(p.scoreRuns).toFixed(2)}`;
    }
    return d;
  };

  const inn1Path = buildPath(inn1Points);
  const inn2Path = buildPath(inn2Points);
  const inn1Wickets = inn1Points.filter((p) => p.isWicket);
  const inn2Wickets = inn2Points.filter((p) => p.isWicket);
  const activeTip =
    match.currentInnings === 2 && inn2Points.length > 0
      ? inn2Points[inn2Points.length - 1]
      : match.currentInnings === 1 && inn1Points.length > 0
        ? inn1Points[inn1Points.length - 1]
        : null;
  const activeTipColor = activeTip?.innings === 2 ? team2Color : team1Color;

  const maxBarRuns = Math.max(12, ...overData.map((o) => o.runs));

  // Tooltip positioning helper (clamps cleanly within container)
  const tooltipLeft = hovered
    ? Math.max(8, Math.min(svgWidth - 184, hovered.pxX - 88))
    : 0;
  const tooltipTop = hovered ? Math.max(4, hovered.pxY - 70) : 0;

  return (
    <section
      aria-label="Worm graph scoring comparison"
      className="border border-[#E5E7EB] bg-white"
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-3 px-4 pb-2.5 pt-3.5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold leading-tight text-[#111827]">
            Worm graph
          </h2>
          <p className="mt-0.5 text-xs text-[#4B5563]">Scoring comparison</p>

          {/* Inline Legend Row with distinct marker shapes */}
          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs font-semibold text-[#111827]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: team1Color }}
                aria-hidden="true"
              />
              {match.teamAShort}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-[2px]"
                style={{ backgroundColor: team2Color }}
                aria-hidden="true"
              />
              {match.teamBShort}
            </span>
          </div>
        </div>

        {/* Top-Right Controls: Worm | Bars toggle + circular collapse button */}
        <div className="flex shrink-0 items-center gap-2">
          <div
            className="inline-flex rounded border border-[#E5E7EB] bg-[#F3F4F6] p-0.5"
            role="group"
            aria-label="Chart view mode"
          >
            <button
              type="button"
              onClick={() => {
                setMode("worm");
                setExpanded(true);
              }}
              className={`rounded-sm px-2.5 py-1 text-[11px] font-bold transition ${
                mode === "worm"
                  ? "bg-white text-[#111827] shadow-sm"
                  : "text-[#4B5563] hover:text-[#111827]"
              }`}
            >
              Worm
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("bars");
                setExpanded(true);
                setHovered(null);
              }}
              className={`rounded-sm px-2.5 py-1 text-[11px] font-bold transition ${
                mode === "bars"
                  ? "bg-white text-[#111827] shadow-sm"
                  : "text-[#4B5563] hover:text-[#111827]"
              }`}
            >
              Bars
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setExpanded((v) => !v);
              setHovered(null);
            }}
            aria-label={expanded ? "Collapse chart" : "Expand chart"}
            aria-expanded={expanded}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#4B5563] transition hover:bg-[#F3F4F6] hover:text-[#111827]"
          >
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {expanded && (
        <div className="border-t border-[#F3F4F6] px-4 pb-4 pt-2">
          {mode === "worm" ? (
            <div
              ref={svgContainerRef}
              className="relative w-full select-none"
              onMouseLeave={() => setHovered(null)}
            >
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="block h-auto w-full overflow-visible"
                role="img"
                aria-label={`Cumulative runs worm graph comparing ${match.teamAShort} and ${match.teamBShort}`}
              >
                {/* Horizontal hairline gridlines & Y-axis ticks (zero vertical gridlines) */}
                {yTicks.map((val) => {
                  const y = toY(val);
                  return (
                    <g key={val}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={svgWidth - padRight}
                        y2={y}
                        stroke="#E5E7EB"
                        strokeWidth="1"
                      />
                      <text
                        x={padLeft - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fontSize="11"
                        fill="#4B5563"
                        className="tabular-nums"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Bottom X-axis baseline & downward tick marks */}
                <line
                  x1={padLeft}
                  y1={padTop + plotH}
                  x2={svgWidth - padRight}
                  y2={padTop + plotH}
                  stroke="#CBD5E1"
                  strokeWidth="1"
                />
                {xTicks.map((ov) => {
                  const x = toX(ov);
                  return (
                    <g key={ov}>
                      <line
                        x1={x}
                        y1={padTop + plotH}
                        x2={x}
                        y2={padTop + plotH + 5}
                        stroke="#CBD5E1"
                        strokeWidth="1"
                      />
                      <text
                        x={x}
                        y={padTop + plotH + 17}
                        textAnchor="middle"
                        fontSize="11"
                        fill="#4B5563"
                        className="tabular-nums"
                      >
                        {ov}
                      </text>
                    </g>
                  );
                })}
                <text
                  x={padLeft}
                  y={svgHeight - 3}
                  textAnchor="start"
                  fontSize="10"
                  fill="#6B7280"
                >
                  overs
                </text>

                {/* Innings 1 curve (Team 1) */}
                {inn1Path && (
                  <path
                    d={inn1Path}
                    fill="none"
                    stroke={team1Color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Innings 2 curve (Team 2 — drawn on top) */}
                {inn2Path && (
                  <path
                    d={inn2Path}
                    fill="none"
                    stroke={team2Color}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Empty waiting message */}
                {inn1Points.length === 0 && inn2Points.length === 0 && (
                  <text
                    x={padLeft + plotW / 2}
                    y={padTop + plotH / 2}
                    textAnchor="middle"
                    fontSize="12"
                    fill="#9CA3AF"
                  >
                    Waiting for first delivery…
                  </text>
                )}

                {/* Invisible hit targets for smooth hover/tap tooltip on all balls */}
                {inn1Points.map((p) => {
                  const cx = toX(p.overLegal);
                  const cy = toY(p.scoreRuns);
                  return (
                    <circle
                      key={`hit1-${p.seq}`}
                      cx={cx}
                      cy={cy}
                      r="9"
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHovered({ point: p, pxX: cx, pxY: cy })}
                      onClick={() =>
                        setHovered((prev) =>
                          prev?.point.seq === p.seq ? null : { point: p, pxX: cx, pxY: cy }
                        )
                      }
                    />
                  );
                })}
                {inn2Points.map((p) => {
                  const cx = toX(p.overLegal);
                  const cy = toY(p.scoreRuns);
                  return (
                    <circle
                      key={`hit2-${p.seq}`}
                      cx={cx}
                      cy={cy}
                      r="9"
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHovered({ point: p, pxX: cx, pxY: cy })}
                      onClick={() =>
                        setHovered((prev) =>
                          prev?.point.seq === p.seq ? null : { point: p, pxX: cx, pxY: cy }
                        )
                      }
                    />
                  );
                })}

                {/* Team 1 Wicket Markers: solid circle r=4.5 with 2px white halo */}
                {inn1Wickets.map((p) => {
                  const cx = toX(p.overLegal);
                  const cy = toY(p.scoreRuns);
                  return (
                    <circle
                      key={`w1-${p.seq}`}
                      cx={cx}
                      cy={cy}
                      r="4.5"
                      fill={team1Color}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                      className="pointer-events-none"
                    />
                  );
                })}

                {/* Team 2 Wicket Markers: solid 8x8 square with 2px white halo */}
                {inn2Wickets.map((p) => {
                  const cx = toX(p.overLegal);
                  const cy = toY(p.scoreRuns);
                  return (
                    <rect
                      key={`w2-${p.seq}`}
                      x={cx - 4}
                      y={cy - 4}
                      width="8"
                      height="8"
                      rx="1"
                      fill={team2Color}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                      className="pointer-events-none"
                    />
                  );
                })}

                {/* Subtle pulsing live tip on active innings latest point */}
                {activeTip && match.status === "live" && (
                  <g className="pointer-events-none">
                    <circle
                      cx={toX(activeTip.overLegal)}
                      cy={toY(activeTip.scoreRuns)}
                      r="8"
                      fill={activeTipColor}
                      opacity="0.25"
                    >
                      <animate
                        attributeName="r"
                        values="4;10;4"
                        dur="1.8s"
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values="0.45;0.05;0.45"
                        dur="1.8s"
                        repeatCount="indefinite"
                      />
                    </circle>
                    {activeTip.innings === 2 ? (
                      <rect
                        x={toX(activeTip.overLegal) - 3.5}
                        y={toY(activeTip.scoreRuns) - 3.5}
                        width="7"
                        height="7"
                        rx="1"
                        fill={activeTipColor}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    ) : (
                      <circle
                        cx={toX(activeTip.overLegal)}
                        cy={toY(activeTip.scoreRuns)}
                        r="3.5"
                        fill={activeTipColor}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    )}
                  </g>
                )}
              </svg>

              {/* Floating Hover / Tap Tooltip */}
              {hovered && (
                <div
                  role="tooltip"
                  className="pointer-events-none absolute z-20 w-44 rounded border border-[#E5E7EB] bg-white px-2.5 py-2 text-[11px] shadow-md"
                  style={{ left: tooltipLeft, top: tooltipTop }}
                >
                  <div className="flex items-center justify-between gap-2 font-bold text-[#111827]">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`inline-block h-2 w-2 ${
                          hovered.point.innings === 2 ? "rounded-[1px]" : "rounded-full"
                        }`}
                        style={{
                          backgroundColor:
                            hovered.point.innings === 2 ? team2Color : team1Color,
                        }}
                      />
                      {hovered.point.teamShort} {hovered.point.scoreRuns}/
                      {hovered.point.scoreWickets}
                    </span>
                    <span className="tabular-nums text-[#4B5563]">
                      ({hovered.point.overLabel})
                    </span>
                  </div>
                  <div className="mt-0.5 tabular-nums text-[#4B5563]">
                    Delivery:{" "}
                    <strong className="text-[#111827]">
                      {hovered.point.deliveryRuns} run
                      {hovered.point.deliveryRuns === 1 ? "" : "s"}
                    </strong>
                    {hovered.point.extraType !== "none"
                      ? ` (${hovered.point.extraType})`
                      : ""}
                  </div>
                  {hovered.point.dismissalLabel && (
                    <div className="mt-1 font-semibold text-[#DC2626]">
                      {hovered.point.dismissalLabel}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Existing Over-by-Over Manhattan Bar Chart */
            <div className="w-full">
              <svg
                viewBox="0 0 360 116"
                className="h-32 w-full"
                role="img"
                aria-label={`Manhattan bar chart for Innings ${match.currentInnings}`}
              >
                <line x1="8" y1="90" x2="352" y2="90" stroke="#E5E7EB" strokeWidth="1" />
                <line
                  x1="8"
                  y1="52"
                  x2="352"
                  y2="52"
                  stroke="#F3F4F6"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                {overData.map((ov, idx) => {
                  const slotWidth = 336 / overData.length;
                  const barWidth = Math.min(36, slotWidth * 0.56);
                  const centerX = 12 + idx * slotWidth + slotWidth / 2;
                  const barHeight = ov.hasData
                    ? Math.max(4, Math.round((ov.runs / maxBarRuns) * 60))
                    : 2;
                  const barY = 90 - barHeight;
                  const barFill = ov.hasData
                    ? ov.wickets > 0
                      ? "#006B54"
                      : ov.runs >= 11
                        ? "#7C3AED"
                        : ov.runs >= 6
                          ? "#2563EB"
                          : "#9CA3AF"
                    : "#E5E7EB";

                  return (
                    <g key={ov.over}>
                      <rect
                        x={centerX - barWidth / 2}
                        y={barY}
                        width={barWidth}
                        height={barHeight}
                        rx="2"
                        fill={barFill}
                      />
                      {ov.hasData && (
                        <text
                          x={centerX}
                          y={barY - 4}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill="#111827"
                          className="tabular-nums"
                        >
                          {ov.runs}
                        </text>
                      )}
                      {ov.wickets > 0 &&
                        Array.from({ length: Math.min(3, ov.wickets) }).map((_, wIdx) => (
                          <circle
                            key={wIdx}
                            cx={centerX + (wIdx - (Math.min(3, ov.wickets) - 1) / 2) * 8}
                            cy={Math.max(8, barY - 19)}
                            r="3.5"
                            fill="#DC2626"
                          />
                        ))}
                      <text
                        x={centerX}
                        y="107"
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="600"
                        fill="#4B5563"
                        className="tabular-nums"
                      >
                        Ov {ov.over}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}

          {/* Deterministic 2nd-Innings Win Predictor Bar (kept cleanly beneath the graph) */}
          {winProb && (
            <div className="mt-3 border-t border-[#E5E7EB] pt-3">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold">
                <span className="tabular-nums text-[#006B54]">
                  {shortBat} {winProb.chasingPct}%
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Win probability
                </span>
                <span className="tabular-nums text-[#4B5563]">
                  {winProb.defendingPct}% {shortBowl}
                </span>
              </div>
              <div
                className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]"
                role="progressbar"
                aria-valuenow={winProb.chasingPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${shortBat} win probability ${winProb.chasingPct}%`}
              >
                <div
                  className="bg-[#006B54] transition-all duration-500"
                  style={{ width: `${winProb.chasingPct}%` }}
                />
                <div
                  className="bg-[#374151] transition-all duration-500"
                  style={{ width: `${winProb.defendingPct}%` }}
                />
              </div>
              <p className="mt-1.5 text-center tabular-nums text-[11px] text-[#4B5563]">
                Need <strong className="text-[#111827]">{winProb.runsNeeded}</strong> off{" "}
                <strong className="text-[#111827]">{winProb.ballsRemaining}</strong> ·{" "}
                <strong className="text-[#111827]">{winProb.wicketsInHand}</strong> wkts left
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
