"use client";

import type { BallEventDTO, InningsSummaryDTO } from "@krikbuzz/shared";

interface BallFeedProps {
  balls: BallEventDTO[];
  summaries: InningsSummaryDTO[];
  loading: boolean;
  replayedSeqs?: Set<number>;
}

function outcomeStyle(ball: BallEventDTO): {
  text: string;
  badgeCls: string;
  borderAccent: string;
} {
  if (ball.isWicket) {
    return {
      text: "W",
      badgeCls: "bg-[#DC2626] text-white font-bold",
      borderAccent: "border-l-[3px] border-l-[#DC2626]",
    };
  }
  if (ball.runsBatter === 6) {
    return {
      text: "6",
      badgeCls: "bg-[#7C3AED] text-white font-bold",
      borderAccent: "border-l-[3px] border-l-[#7C3AED]",
    };
  }
  if (ball.runsBatter === 4) {
    return {
      text: "4",
      badgeCls: "bg-[#2563EB] text-white font-bold",
      borderAccent: "border-l-[3px] border-l-[#2563EB]",
    };
  }
  if (ball.extraType === "wide") {
    return {
      text: ball.totalRuns > 1 ? `${ball.totalRuns}wd` : "wd",
      badgeCls: "bg-[#F3F4F6] text-[#1F2937] font-semibold border border-[#E5E7EB]",
      borderAccent: "border-l-[3px] border-l-transparent",
    };
  }
  if (ball.extraType === "noball") {
    return {
      text: ball.totalRuns > 1 ? `${ball.totalRuns}nb` : "nb",
      badgeCls: "bg-[#F3F4F6] text-[#1F2937] font-semibold border border-[#E5E7EB]",
      borderAccent: "border-l-[3px] border-l-transparent",
    };
  }
  if (ball.extraType === "bye" || ball.extraType === "legbye") {
    return {
      text: `${ball.totalRuns}${ball.extraType === "bye" ? "b" : "lb"}`,
      badgeCls: "bg-[#F3F4F6] text-[#1F2937] font-semibold border border-[#E5E7EB]",
      borderAccent: "border-l-[3px] border-l-transparent",
    };
  }
  return {
    text: String(ball.totalRuns),
    badgeCls:
      ball.totalRuns === 0
        ? "bg-[#F3F4F6] text-[#4B5563] font-semibold"
        : "bg-[#F3F4F6] text-[#1F2937] font-semibold",
    borderAccent: "border-l-[3px] border-l-transparent",
  };
}

function teamShort(team: string): string {
  const words = team.trim().split(/\s+/);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words[0].slice(0, 3).toUpperCase();
}

export function BallFeed({ balls, summaries, loading, replayedSeqs }: BallFeedProps) {
  // Compute over totals from all balls in view so end-of-over bars stay accurate
  const overRunsMap = new Map<string, number>();
  for (const b of balls) {
    const key = `${b.innings}:${b.over}`;
    overRunsMap.set(key, (overRunsMap.get(key) ?? 0) + b.totalRuns);
  }

  const descending = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section aria-label="Ball by ball commentary" className="space-y-3">
      {/* Innings Summary Editorial Callout (clean broadcast style, no sparkles) */}
      {summaries.map((summary) => (
        <div
          key={`${summary.innings}-${summary.createdAt}`}
          className="border border-[#E5E7EB] border-l-[3px] border-l-[#006B54] bg-white px-4 py-3.5"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-bold uppercase tracking-wide text-[#006B54]">
              Innings {summary.innings} Summary · {summary.team}
            </h3>
            <span className="tabular-nums text-xs font-semibold text-[#111827]">
              {summary.runs}/{summary.wickets} ({summary.overs} ov · RR {(summary.runRate ?? 0).toFixed(2)})
            </span>
          </div>
          <ul className="space-y-1 text-[13px] leading-snug text-[#4B5563]">
            {summary.highlights.map((h, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#006B54]" />
                <span>{h}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {/* Single Clean ESPNcricinfo-style White Commentary Sheet */}
      <div className="overflow-hidden border border-[#E5E7EB] bg-white">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
            Ball-by-Ball Commentary
          </h2>
          <span className="tabular-nums text-[11px] font-medium text-[#4B5563]">
            {descending.length} {descending.length === 1 ? "delivery" : "deliveries"}
          </span>
        </div>

        {loading && descending.length === 0 ? (
          <div className="divide-y divide-[#E5E7EB]">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex gap-3 px-4 py-3.5">
                <div className="h-9 w-12 animate-pulse rounded bg-[#F3F4F6]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-40 animate-pulse rounded bg-[#F3F4F6]" />
                  <div className="h-3.5 w-full animate-pulse rounded bg-[#F3F4F6]" />
                </div>
              </div>
            ))}
          </div>
        ) : descending.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#111827]">
              Match is about to begin
            </p>
            <p className="mt-1 text-xs text-[#4B5563]">
              Deliveries and commentary will appear here live.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E5E7EB]">
            {descending.map((ball, idx) => {
              const style = outcomeStyle(ball);
              const overKey = `${ball.innings}:${ball.over}`;
              const overRuns = overRunsMap.get(overKey) ?? 0;
              const isNewest = idx === 0;

              return (
                <div key={ball.seq}>
                  {/* End-of-Over Summary Bar */}
                  {ball.isOverComplete && (
                    <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-[#111827]">
                      <span>
                        End of Over {ball.over} ·{" "}
                        <span className="tabular-nums text-[#006B54]">
                          {overRuns} {overRuns === 1 ? "Run" : "Runs"}
                        </span>
                      </span>
                      <span className="tabular-nums text-[#4B5563]">
                        {teamShort(ball.battingTeam)} {ball.score.runs}/{ball.score.wickets}
                      </span>
                    </div>
                  )}

                  {/* Single Delivery Row */}
                  <article
                    className={`flex items-start gap-3 px-4 py-3 transition-colors ${style.borderAccent} ${
                      isNewest ? "animate-ball-arrive" : "bg-white"
                    }`}
                  >
                    {/* Fixed 64px left column */}
                    <div className="flex w-16 shrink-0 items-center justify-between gap-2 pt-0.5">
                      <span className="tabular-nums text-[12px] font-bold text-[#4B5563]">
                        {ball.overLabel}
                      </span>
                      <span
                        className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-1 text-[11px] leading-none tabular-nums ${style.badgeCls}`}
                      >
                        {style.text}
                      </span>
                    </div>

                    {/* Right commentary column */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[13px] font-bold leading-snug text-[#111827]">
                          {ball.bowler} to {ball.striker}
                        </p>
                        {replayedSeqs?.has(ball.seq) && (
                          <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#006B54] ring-1 ring-[#006B54]/25">
                            Replayed
                          </span>
                        )}
                      </div>
                      {ball.commentary ? (
                        <p className="mt-0.5 text-[13px] leading-relaxed text-[#4B5563]">
                          {ball.commentary}
                        </p>
                      ) : (
                        <p className="mt-0.5 text-[12px] italic text-[#9CA3AF]">
                          Updating commentary…
                        </p>
                      )}
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
