"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  X,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { useVoiceAsk } from "@/hooks/useVoiceAsk";
import type { LastGroundingProof } from "./EvaluatorDrawer";

interface AskDrawerProps {
  matchId: string;
  open: boolean;
  onClose: () => void;
  onGroundingProof?: (proof: LastGroundingProof) => void;
}

interface QAItem {
  id: number;
  question: string;
  answer: string;
  answerable: boolean;
  sources: string[];
}

const SUGGESTIONS = [
  "Who is the top scorer?",
  "Runs in the last over?",
  "Best bowler so far?",
];

export function AskDrawer({ matchId, open, onClose, onGroundingProof }: AskDrawerProps) {
  const [question, setQuestion] = useState("");
  const [items, setItems] = useState<QAItem[]>([]);
  const [loading, setLoading] = useState(false);

  const voice = useVoiceAsk((transcript) => {
    setQuestion(transcript);
    void submitQuestion(transcript);
  });

  async function submitQuestion(qText: string) {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setItems((prev) => [
        {
          id: Date.now(),
          question: trimmed,
          answer: res.answer,
          answerable: res.answerable,
          sources: res.sources,
        },
        ...prev,
      ]);
      onGroundingProof?.({
        question: trimmed,
        answer: res.answer,
        answerable: res.answerable,
        provider: res.provider,
        sources: res.sources,
        timestamp: new Date().toISOString(),
      });
      setQuestion("");
      voice.speak(res.answer);
    } catch (err) {
      setItems((prev) => [
        {
          id: Date.now(),
          question: trimmed,
          answer:
            err instanceof ApiError
              ? err.message
              : "Could not query match stats.",
          answerable: false,
          sources: [],
        },
        ...prev,
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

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
      aria-label="Ask the Match assistant"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[#E5E7EB] bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-[#006B54] px-4 py-3 text-white">
          <div>
            <h2 className="text-sm font-bold tracking-tight">Ask the Match</h2>
            <p className="text-[11px] text-emerald-100">
              Verified answers from live match data
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => voice.setSpeakEnabled(!voice.speakEnabled)}
              aria-label={
                voice.speakEnabled
                  ? "Mute voice read-aloud"
                  : "Enable voice read-aloud"
              }
              title={voice.speakEnabled ? "Read-aloud ON" : "Read-aloud OFF"}
              className={`rounded border p-1.5 transition ${
                voice.speakEnabled
                  ? "border-[#00E676]/60 bg-[#00E676]/20 text-white"
                  : "border-white/25 bg-white/10 text-emerald-50 hover:bg-white/20"
              }`}
            >
              {voice.speakEnabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Ask the Match drawer"
              className="rounded p-1.5 text-emerald-50 hover:bg-white/15"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Input & Prominent Voice Mic */}
        <div className="border-b border-[#E5E7EB] bg-[#F8FAFC] p-4">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about score, batters, or overs…"
              aria-label="Ask a question about the match"
              className="flex-1 rounded border border-[#D1D5DB] bg-white px-3 py-2.5 text-xs text-[#111827] placeholder-[#6B7280] outline-none focus:border-[#006B54]"
            />
            <button
              type="button"
              onClick={voice.toggleListening}
              disabled={!voice.supported}
              aria-label={voice.listening ? "Stop voice input" : "Start voice input"}
              title={
                !voice.supported
                  ? "Voice input not supported in this browser"
                  : voice.listening
                    ? "Listening…"
                    : "Ask with voice"
              }
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded border transition ${
                voice.listening
                  ? "animate-pulse border-[#DC2626] bg-[#DC2626] text-white"
                  : voice.supported
                    ? "border-[#006B54] bg-[#ECFDF5] text-[#006B54] hover:bg-[#006B54] hover:text-white"
                    : "cursor-not-allowed border-[#E5E7EB] bg-[#F3F4F6] text-[#9CA3AF]"
              }`}
            >
              {voice.listening ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>
            <button
              type="submit"
              disabled={loading}
              aria-label="Submit question"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded bg-[#006B54] px-3.5 text-white transition hover:bg-[#004D3C] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          {/* 3 One-Tap Suggested Questions */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void submitQuestion(s)}
                className="rounded-full border border-[#D1D5DB] bg-white px-3 py-1 text-[11px] font-medium text-[#111827] transition hover:border-[#006B54] hover:text-[#006B54]"
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* History */}
        <div className="flex-1 divide-y divide-[#E5E7EB] overflow-y-auto px-4">
          {loading && (
            <div className="py-4 text-xs font-medium text-[#006B54]">
              Checking live match records…
            </div>
          )}

          {items.length === 0 && !loading && (
            <div className="py-12 text-center text-xs leading-relaxed text-[#6B7280]">
              Tap a quick question above or use the microphone button to ask by
              voice. Questions outside recorded match facts are refused.
            </div>
          )}

          {items.map((item) => (
            <div key={item.id} className="py-4">
              <p className="text-xs font-bold text-[#111827]">{item.question}</p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#4B5563]">
                {item.answer}
              </p>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium">
                {item.answerable ? (
                  <span className="inline-flex items-center gap-1 text-[#006B54]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Verified from match data
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#D97706]">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Unavailable in match data
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
