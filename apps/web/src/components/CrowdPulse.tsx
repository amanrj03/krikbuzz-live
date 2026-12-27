"use client";

import type { ReactionEmoji } from "@krikbuzz/shared";

export interface FloatingBubble {
  id: string;
  emoji: ReactionEmoji;
  offsetX: number;
}

const EMOJIS: ReactionEmoji[] = ["🔥", "👏", "😱", "🏏"];

export function CrowdPulseBar({
  onReact,
  disabled = false,
}: {
  onReact: (emoji: ReactionEmoji) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="flex items-center justify-between gap-2 border border-[#E5E7EB] bg-white px-3 py-2"
      aria-label="Crowd reactions"
    >
      <span className="text-[11px] font-bold uppercase tracking-wider text-[#4B5563]">
        Crowd Pulse
      </span>
      <div className="flex items-center gap-1.5">
        {EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            disabled={disabled}
            onClick={() => onReact(emoji)}
            aria-label={`React with ${emoji}`}
            className="inline-flex h-8 w-9 items-center justify-center rounded border border-[#E5E7EB] bg-[#F8FAFC] text-base transition hover:scale-110 hover:border-[#006B54] active:scale-95 disabled:opacity-40"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FloatingReactions({ bubbles }: { bubbles: FloatingBubble[] }) {
  if (bubbles.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed bottom-20 right-4 z-40 h-44 w-28 overflow-hidden sm:right-8"
      aria-hidden="true"
    >
      {bubbles.map((b) => (
        <span
          key={b.id}
          className="animate-float-reaction absolute bottom-0 text-2xl drop-shadow-sm"
          style={{ right: `${b.offsetX}px` }}
        >
          {b.emoji}
        </span>
      ))}
    </div>
  );
}
