"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Send, ShieldAlert, Clock } from "lucide-react";
import type { ChatMessageDTO, UserDTO } from "@krikbuzz/shared";
import { api, ApiError } from "@/lib/api";

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessageDTO[];
  token: string | null;
  user: UserDTO | null;
  onRequireAuth: () => void;
  embedded?: boolean;
}

export function ChatPanel({
  matchId,
  messages,
  token,
  user,
  onRequireAuth,
  embedded = false,
}: ChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{
    kind: "rate" | "mod" | "gen";
    text: string;
  } | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Scroll ONLY the internal chat list — never scroll the outer browser window
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      await api.sendChat(matchId, trimmed, token);
      setText("");
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setError({ kind: "rate", text: err.message });
        } else if (err.status === 422) {
          setError({ kind: "mod", text: `Blocked: ${err.message}` });
        } else {
          setError({ kind: "gen", text: err.message });
        }
      } else {
        setError({ kind: "gen", text: "Failed to send message." });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className={`flex h-[340px] flex-col bg-white sm:h-[360px] ${
        embedded ? "" : "border border-[#E5E7EB]"
      }`}
    >
      <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#F8FAFC] px-4 py-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#111827]">
          Fan Chat
        </h3>
        <span className="text-[10px] font-medium text-[#4B5563]">
          Moderated · 5 msgs / 10s
        </span>
      </div>

      <div
        ref={listRef}
        className="flex-1 divide-y divide-[#F3F4F6] overflow-y-auto px-4 py-2"
        aria-live="polite"
      >
        {messages.length === 0 ? (
          <p className="py-12 text-center text-xs text-[#6B7280]">
            No messages yet. Share your thoughts on the match.
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.userId === user?.id;
            return (
              <div key={m.id} className="py-2.5">
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span
                    className={`font-bold ${
                      mine ? "text-[#006B54]" : "text-[#111827]"
                    }`}
                  >
                    {m.userName}
                  </span>
                  {m.userRole === "admin" && (
                    <span className="rounded bg-[#006B54]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#006B54]">
                      Admin
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[13px] leading-snug text-[#4B5563]">
                  {m.text}
                </p>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-[#E5E7EB] bg-[#F8FAFC] p-3">
        {error && (
          <div
            role="alert"
            className={`mb-2 flex items-center gap-2 rounded border px-3 py-2 text-[11px] font-medium ${
              error.kind === "rate"
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : "border-[#DC2626]/30 bg-[#FEF2F2] text-[#DC2626]"
            }`}
          >
            {error.kind === "rate" ? (
              <Clock className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{error.text}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            value={text}
            maxLength={280}
            onChange={(e) => setText(e.target.value)}
            placeholder={user ? "Write a message…" : "Sign in to chat…"}
            aria-label="Chat message"
            className="flex-1 rounded border border-[#D1D5DB] bg-white px-3 py-2 text-xs text-[#111827] placeholder-[#6B7280] outline-none focus:border-[#006B54]"
          />
          <button
            type="submit"
            disabled={sending}
            aria-label="Send message"
            className="inline-flex items-center justify-center rounded bg-[#006B54] px-3.5 py-2 text-white transition hover:bg-[#004D3C] disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
