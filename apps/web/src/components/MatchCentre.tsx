"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  formatOvers,
  type BallEventDTO,
  type ChatMessageDTO,
  type InningsSummaryDTO,
  type LeaderboardEntryDTO,
  type MatchDTO,
  type UserDTO,
  type WSServerEvent,
} from "@krikbuzz/shared";
import { api, type MyPrediction, type ScorecardData } from "@/lib/api";
import { loadOfflineMatch, saveOfflineMatch } from "@/lib/offline-db";
import { useMatchSocket } from "@/hooks/useMatchSocket";
import { ScoreboardHeader, type BroadcastEventBanner } from "./ScoreboardHeader";
import { BallFeed } from "./BallFeed";
import { MatchMomentum } from "./MatchMomentum";
import { CrowdPulseBar, FloatingReactions, type FloatingBubble } from "./CrowdPulse";
import { ScorecardPanel } from "./ScorecardPanel";
import { PredictionsPanel } from "./PredictionsPanel";
import { ChatPanel } from "./ChatPanel";
import { AskDrawer } from "./AskDrawer";
import { AuthModal } from "./AuthModal";
import { AdminSimPanel } from "./AdminSimPanel";
import { EvaluatorDrawer, type LastGroundingProof } from "./EvaluatorDrawer";
import type { ReactionEmoji } from "@krikbuzz/shared";

type PrimaryTab = "live" | "scorecard";
type RailTab = "predict" | "chat";
type MobileTab = PrimaryTab | RailTab;

const AUTH_TOKEN_KEY = "krikbuzz_auth_token";
const AUTH_USER_KEY = "krikbuzz_auth_user";
const NOTIFY_KEY = "krikbuzz_wicket_alerts";

export function MatchCentre({ matchId = "demo" }: { matchId?: string }) {
  const [match, setMatch] = useState<MatchDTO | null>(null);
  const [scorecard, setScorecard] = useState<ScorecardData | null>(null);
  const [balls, setBalls] = useState<BallEventDTO[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryDTO[]>([]);
  const [chat, setChat] = useState<ChatMessageDTO[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntryDTO[]>([]);
  const [myPredictions, setMyPredictions] = useState<MyPrediction[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOfflineCached, setIsOfflineCached] = useState(false);
  const [initialSince, setInitialSince] = useState(0);
  const [wsReady, setWsReady] = useState(false);

  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>("live");
  const [railTab, setRailTab] = useState<RailTab>("predict");
  const [mobileTab, setMobileTab] = useState<MobileTab>("live");

  const [askOpen, setAskOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [wicketFlash, setWicketFlash] = useState(false);
  const [scorePop, setScorePop] = useState(false);
  const [eventBanner, setEventBanner] = useState<BroadcastEventBanner | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [replayedSeqs, setReplayedSeqs] = useState<Set<number>>(() => new Set());
  const [bubbles, setBubbles] = useState<FloatingBubble[]>([]);
  const [groundingProof, setGroundingProof] = useState<LastGroundingProof | null>(null);

  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserDTO | null>(null);

  const notifyEnabledRef = useRef(false);
  notifyEnabledRef.current = notificationsEnabled;
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const spawnBubble = useCallback((emoji: ReactionEmoji) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const offsetX = Math.floor(Math.random() * 64);
    setBubbles((prev) => [...prev.slice(-14), { id, emoji, offsetX }]);
    setTimeout(() => {
      setBubbles((prev) => prev.filter((b) => b.id !== id));
    }, 1700);
  }, []);

  const triggerEventFlash = useCallback((ball: BallEventDTO) => {
    let nextBanner: BroadcastEventBanner | null = null;
    if (ball.isWicket) {
      nextBanner = {
        id: ball.seq,
        kind: "wicket",
        label: "WICKET!",
        detail: `${ball.dismissedBatter || ball.striker} out · ${ball.bowler} strikes`,
      };
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([60, 40, 90]);
      }
    } else if (ball.runsBatter === 6) {
      nextBanner = {
        id: ball.seq,
        kind: "six",
        label: "SIX!",
        detail: `${ball.striker} clears the ropes off ${ball.bowler}`,
      };
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([40, 20, 40]);
      }
    } else if (ball.runsBatter === 4) {
      nextBanner = {
        id: ball.seq,
        kind: "four",
        label: "FOUR!",
        detail: `${ball.striker} finds the boundary off ${ball.bowler}`,
      };
    }

    if (nextBanner) {
      setEventBanner(nextBanner);
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = setTimeout(() => {
        setEventBanner(null);
      }, 1800);
    }
  }, []);

  // Register Service Worker for offline PWA support
  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    try {
      const savedToken = localStorage.getItem(AUTH_TOKEN_KEY);
      const savedUser = localStorage.getItem(AUTH_USER_KEY);
      const savedNotify = localStorage.getItem(NOTIFY_KEY) === "true";
      if (savedToken && savedUser) {
        setToken(savedToken);
        setUser(JSON.parse(savedUser) as UserDTO);
      }
      if (
        savedNotify &&
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        setNotificationsEnabled(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Load initial match state (with IndexedDB offline fallback)
  useEffect(() => {
    let active = true;
    async function hydrate() {
      const cached = await loadOfflineMatch(matchId);
      if (cached && active) {
        setMatch(cached.match);
        setScorecard(cached.scorecard);
        setBalls(cached.balls);
        setSummaries(cached.match.inningsSummaries ?? []);
        setInitialSince(cached.lastSeq);
        setIsOfflineCached(true);
        setLoading(false);
      }

      try {
        const [matchRes, lbRes, chatRes] = await Promise.all([
          api.getMatch(matchId),
          api.getLeaderboard(matchId),
          api.getChat(matchId),
        ]);
        const ballsRes = await api.getBalls(
          matchId,
          0,
          matchRes.match.cycleNumber
        );

        if (!active) return;
        setMatch(matchRes.match);
        setScorecard(matchRes.scorecard);
        setSummaries(matchRes.match.inningsSummaries ?? []);
        setBalls(
          ballsRes.balls.filter(
            (b) => b.cycleNumber === matchRes.match.cycleNumber
          )
        );
        setLeaderboard(lbRes.leaderboard);
        setChat(chatRes.messages);
        setInitialSince(matchRes.match.lastSeq);
        setIsOfflineCached(false);
        setError(null);
        setLoading(false);

        await saveOfflineMatch({
          matchId,
          match: matchRes.match,
          scorecard: matchRes.scorecard,
          balls: ballsRes.balls,
          lastSeq: matchRes.match.lastSeq,
          cachedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (!active) return;
        if (!cached) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not reach Krikbuzz Live server."
          );
        } else {
          setIsOfflineCached(true);
        }
        setLoading(false);
      } finally {
        if (active) setWsReady(true);
      }
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, [matchId]);

  // Fetch user's predictions when signed in
  useEffect(() => {
    if (!token || !user) {
      setMyPredictions([]);
      return;
    }
    api
      .getMyPredictions(matchId, token)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => {});
  }, [matchId, token, user, match?.cycleNumber]);

  const refreshScorecard = useCallback(async () => {
    try {
      const res = await api.getMatch(matchId);
      setScorecard(res.scorecard);
      setMatch(res.match);
      if (token) {
        api
          .getMyPredictions(matchId, token)
          .then((p) => setMyPredictions(p.predictions))
          .catch(() => {});
      }
    } catch {
      // ignore transient refresh failure
    }
  }, [matchId, token]);

  const handleWicketNotification = useCallback((ball: BallEventDTO) => {
    if (!notifyEnabledRef.current) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    try {
      new Notification(`WICKET! ${ball.dismissedBatter || ball.striker} OUT`, {
        body: `${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets} (${ball.score.overs}) — ${ball.bowler} strikes!`,
        icon: "/icon.svg",
        tag: `wicket-${ball.seq}`,
      });
    } catch {
      // ignore notification error
    }
  }, []);

  const handleSocketEvent = useCallback(
    (event: WSServerEvent, meta: { isReplayCatchup: boolean }) => {
      setIsOfflineCached(false);

      if (event.type === "reaction") {
        const copies = Math.min(3, event.count ?? 1);
        for (let i = 0; i < copies; i++) {
          spawnBubble(event.emoji);
        }
        return;
      }

      if (event.type === "snapshot") {
        setMatch(event.match);
        setSummaries(event.match.inningsSummaries ?? []);
        return;
      }

      if (event.type === "match_reset") {
        setBalls([]);
        setSummaries([]);
        setScorecard(null);
        setMyPredictions([]);
        setLeaderboard([]);
        setReplayedSeqs(new Set());
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                cycleNumber: event.cycleNumber,
                lastSeq: event.lastSeq,
                currentInnings: 1,
                runs: 0,
                wickets: 0,
                legalBalls: 0,
                overs: "0.0",
                runRate: 0,
                targetRuns: null,
                requiredRunRate: null,
                firstInningsScore: null,
                status: "live",
                statusText: event.statusText,
                inningsSummaries: [],
              }
            : prev
        );
        void refreshScorecard();
        return;
      }

      if (event.type === "ball") {
        let cycleChanged = false;
        setMatch((prev) => {
          if (!prev) return prev;
          cycleChanged = event.cycleNumber > prev.cycleNumber;
          const isSecond = event.innings === 2;
          const updated: MatchDTO = {
            ...prev,
            cycleNumber: event.cycleNumber,
            currentInnings: event.innings,
            battingTeam: event.battingTeam,
            bowlingTeam: event.bowlingTeam,
            runs: event.score.runs,
            wickets: event.score.wickets,
            legalBalls: event.score.legalBalls,
            overs: event.score.overs || formatOvers(event.score.legalBalls),
            runRate: event.score.runRate,
            targetRuns: isSecond ? event.score.target ?? prev.targetRuns : null,
            requiredRunRate: isSecond ? event.score.requiredRunRate : null,
            firstInningsScore: cycleChanged || !isSecond ? null : prev.firstInningsScore,
            lastSeq: Math.max(prev.lastSeq, event.seq),
            striker: event.striker,
            nonStriker: event.nonStriker,
            bowler: event.bowler,
            updatedAt: event.createdAt,
          };
          return updated;
        });

        setBalls((prev) => {
          const base = cycleChanged
            ? prev.filter((b) => b.cycleNumber === event.cycleNumber)
            : prev;
          if (base.some((b) => b.seq === event.seq)) return base;
          const next = [...base, event];
          return next.length > 360 ? next.slice(-360) : next;
        });

        if (cycleChanged) {
          setSummaries([]);
          setScorecard(null);
          setLeaderboard([]);
          setMyPredictions([]);
          setReplayedSeqs(new Set());
        }

        if (meta.isReplayCatchup) {
          setReplayedSeqs((prev) => {
            const next = new Set(prev);
            next.add(event.seq);
            return next;
          });
        }

        setScorePop(true);
        setTimeout(() => setScorePop(false), 320);

        if (!meta.isReplayCatchup) {
          triggerEventFlash(event);
        }

        if (event.isWicket) {
          setWicketFlash(true);
          setTimeout(() => setWicketFlash(false), 900);
          if (!meta.isReplayCatchup) {
            handleWicketNotification(event);
          }
        }

        // Refresh live mini-table & scorecard smoothly so batter/bowler figures stay exact
        void refreshScorecard();
        return;
      }

      if (event.type === "commentary") {
        setBalls((prev) =>
          prev.map((b) =>
            b.seq === event.seq ? { ...b, commentary: event.commentary } : b
          )
        );
        return;
      }

      if (event.type === "chat") {
        setChat((prev) => {
          if (prev.some((m) => m.id === event.id)) return prev;
          return [...prev, event].slice(-100);
        });
        return;
      }

      if (event.type === "leaderboard") {
        setLeaderboard(event.entries);
        if (token) {
          api
            .getMyPredictions(matchId, token)
            .then((p) => setMyPredictions(p.predictions))
            .catch(() => {});
        }
        return;
      }

      if (event.type === "innings_summary") {
        setSummaries((prev) => [
          ...prev.filter((s) => s.innings !== event.summary.innings),
          event.summary,
        ]);
      }
    },
    [handleWicketNotification, matchId, refreshScorecard, scorecard, spawnBubble, token, triggerEventFlash]
  );

  // Persist latest full scorecard & balls snapshot into IndexedDB whenever it updates
  useEffect(() => {
    if (!match) return;
    void saveOfflineMatch({
      matchId,
      match,
      scorecard,
      balls,
      lastSeq: match.lastSeq,
      cachedAt: new Date().toISOString(),
    });
  }, [matchId, match, scorecard, balls]);

  const socket = useMatchSocket({
    matchId,
    initialSince,
    enabled: wsReady,
    onEvent: handleSocketEvent,
  });

  // Track which overs already have at least one ball bowled (strictly 1-based `${innings}:${over}`)
  const startedOvers = useMemo(() => {
    const set = new Set<string>();
    for (const b of balls) {
      if (!match || b.cycleNumber === match.cycleNumber) {
        set.add(`${b.innings}:${b.over}`);
      }
    }
    return set;
  }, [balls, match]);

  const currentCycleBalls = useMemo(() => {
    if (!match) return balls;
    return balls.filter((b) => b.cycleNumber === match.cycleNumber);
  }, [balls, match]);

  async function toggleNotifications() {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      localStorage.setItem(NOTIFY_KEY, "false");
      return;
    }
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const permission = await Notification.requestPermission();
    if (permission === "granted") {
      setNotificationsEnabled(true);
      localStorage.setItem(NOTIFY_KEY, "true");
    }
  }

  function handleAuthenticated(newToken: string, newUser: UserDTO) {
    setToken(newToken);
    setUser(newUser);
    try {
      localStorage.setItem(AUTH_TOKEN_KEY, newToken);
      localStorage.setItem(AUTH_USER_KEY, JSON.stringify(newUser));
    } catch {
      // ignore storage errors
    }
  }

  function handleLogout() {
    setToken(null);
    setUser(null);
    try {
      localStorage.removeItem(AUTH_TOKEN_KEY);
      localStorage.removeItem(AUTH_USER_KEY);
    } catch {
      // ignore
    }
  }

  function handleTopTabClick(tab: MobileTab) {
    setMobileTab(tab);
    if (tab === "live" || tab === "scorecard") {
      setPrimaryTab(tab);
    } else {
      setRailTab(tab);
    }
  }

  // Resize guard: when resizing from mobile/tablet up to desktop (lg: >= 1024px),
  // ensure Predictions / Fan Chat never stay stuck as a primary left-column state.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const syncForDesktop = () => {
      if (mq.matches) {
        setMobileTab((curr) => {
          if (curr === "predict" || curr === "chat") {
            setRailTab(curr);
            setPrimaryTab((p) => (p === "scorecard" ? "scorecard" : "live"));
            return "live";
          }
          return curr;
        });
      }
    };
    syncForDesktop();
    mq.addEventListener("change", syncForDesktop);
    return () => mq.removeEventListener("change", syncForDesktop);
  }, []);

  if (loading && !match) {
    return (
      <div className="min-h-screen bg-[#F2F4F7]">
        <div className="h-44 animate-pulse bg-[#006B54]" />
        <div className="mx-auto max-w-6xl space-y-4 p-4">
          <div className="h-10 animate-pulse border border-[#E5E7EB] bg-white" />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
            <div className="h-96 animate-pulse border border-[#E5E7EB] bg-white" />
            <div className="h-96 animate-pulse border border-[#E5E7EB] bg-white" />
          </div>
        </div>
      </div>
    );
  }

  if (!match) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2F4F7] p-4">
        <div className="max-w-md border border-[#E5E7EB] bg-white p-6 text-center">
          <AlertTriangle className="mx-auto mb-3 h-8 w-8 text-[#DC2626]" />
          <h1 className="text-base font-bold text-[#111827]">
            Unable to load live match
          </h1>
          <p className="mt-1 text-xs text-[#4B5563]">
            {error || "Please verify the API server is running on port 4000."}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded bg-[#006B54] px-4 py-2 text-xs font-bold text-white hover:bg-[#004D3C]"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F4F7] pb-12 text-[#111827]">
      <ScoreboardHeader
        match={match}
        scorecard={scorecard}
        recentBalls={currentCycleBalls}
        connectionStatus={socket.status}
        wicketFlash={wicketFlash}
        scorePop={scorePop}
        eventBanner={eventBanner}
        isOfflineCached={isOfflineCached}
        notificationsEnabled={notificationsEnabled}
        onToggleNotifications={() => void toggleNotifications()}
        onOpenAsk={() => setAskOpen(true)}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      {/* Sticky White Sub-Navigation Bar */}
      <nav
        aria-label="Match centre sections"
        className="sticky top-0 z-30 border-b border-[#E5E7EB] bg-white"
      >
        <div
          role="tablist"
          aria-label="Match views"
          className="mx-auto flex max-w-6xl items-center overflow-x-auto px-4"
        >
          {(
            [
              { id: "live", label: "Live", desktopVisible: true },
              { id: "scorecard", label: "Scorecard", desktopVisible: true },
              { id: "predict", label: "Predictions", desktopVisible: false },
              { id: "chat", label: "Fan Chat", desktopVisible: false },
            ] as Array<{ id: MobileTab; label: string; desktopVisible: boolean }>
          ).map((tab) => {
            const isMobileActive = mobileTab === tab.id;
            const isDesktopActive = tab.desktopVisible && tab.id === primaryTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isMobileActive || isDesktopActive}
                onClick={() => handleTopTabClick(tab.id)}
                className={`relative shrink-0 whitespace-nowrap border-b-[3px] px-4 py-3 text-[13px] font-bold transition ${
                  tab.desktopVisible ? "" : "lg:hidden"
                } ${
                  isMobileActive
                    ? "border-[#006B54] text-[#006B54]"
                    : isDesktopActive
                      ? "border-transparent text-[#4B5563] lg:border-[#006B54] lg:text-[#006B54]"
                      : "border-transparent text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl space-y-4 px-4 pt-4">
        {user?.role === "admin" && token && (
          <AdminSimPanel matchId={match.id} token={token} />
        )}

        {/* Mobile Single-Column Tab View */}
        <div className="space-y-3 lg:hidden">
          {mobileTab === "live" && (
            <>
              <MatchMomentum match={match} balls={currentCycleBalls} />
              <CrowdPulseBar
                onReact={(emoji) => socket.sendReaction(emoji)}
                disabled={socket.status !== "live"}
              />
              <BallFeed
                balls={currentCycleBalls}
                summaries={summaries}
                loading={loading}
                replayedSeqs={replayedSeqs}
              />
            </>
          )}
          {mobileTab === "scorecard" && (
            <ScorecardPanel match={match} scorecard={scorecard} />
          )}
          {mobileTab === "predict" && (
            <PredictionsPanel
              match={match}
              token={token}
              user={user}
              myPredictions={myPredictions}
              leaderboard={leaderboard}
              startedOvers={startedOvers}
              onPredictionSaved={(pred) =>
                setMyPredictions((prev) => [...prev, pred])
              }
              onRequireAuth={() => setAuthOpen(true)}
            />
          )}
          {mobileTab === "chat" && (
            <div className="space-y-3">
              <CrowdPulseBar
                onReact={(emoji) => socket.sendReaction(emoji)}
                disabled={socket.status !== "live"}
              />
              <ChatPanel
                matchId={match.id}
                messages={chat}
                token={token}
                user={user}
                onRequireAuth={() => setAuthOpen(true)}
              />
            </div>
          )}
        </div>

        {/* Desktop 65% / 35% Broadcast Layout */}
        <div className="hidden lg:grid lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:items-start lg:gap-4">
          {/* Left Primary Column (65%) */}
          <div className="min-w-0 space-y-4">
            {primaryTab === "live" ? (
              <>
                <MatchMomentum match={match} balls={currentCycleBalls} />
                <BallFeed
                  balls={currentCycleBalls}
                  summaries={summaries}
                  loading={loading}
                  replayedSeqs={replayedSeqs}
                />
              </>
            ) : (
              <ScorecardPanel match={match} scorecard={scorecard} />
            )}
          </div>

          {/* Right Tabbed Rail (35%) */}
          <aside className="sticky top-[60px] min-w-0 space-y-3">
            <CrowdPulseBar
              onReact={(emoji) => socket.sendReaction(emoji)}
              disabled={socket.status !== "live"}
            />
            <div className="overflow-hidden border border-[#E5E7EB] bg-white">
              <div className="grid grid-cols-2 border-b border-[#E5E7EB] bg-[#F8FAFC]">
                <button
                  type="button"
                  onClick={() => {
                    setRailTab("predict");
                    setMobileTab("predict");
                  }}
                  className={`border-b-2 py-2.5 text-xs font-bold transition ${
                    railTab === "predict"
                      ? "border-[#006B54] bg-white text-[#006B54]"
                      : "border-transparent text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  Predictions & Board
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRailTab("chat");
                    setMobileTab("chat");
                  }}
                  className={`border-b-2 py-2.5 text-xs font-bold transition ${
                    railTab === "chat"
                      ? "border-[#006B54] bg-white text-[#006B54]"
                      : "border-transparent text-[#4B5563] hover:text-[#111827]"
                  }`}
                >
                  Fan Chat
                </button>
              </div>

              {railTab === "predict" ? (
                <PredictionsPanel
                  match={match}
                  token={token}
                  user={user}
                  myPredictions={myPredictions}
                  leaderboard={leaderboard}
                  startedOvers={startedOvers}
                  onPredictionSaved={(pred) =>
                    setMyPredictions((prev) => [...prev, pred])
                  }
                  onRequireAuth={() => setAuthOpen(true)}
                  embedded
                />
              ) : (
                <ChatPanel
                  matchId={match.id}
                  messages={chat}
                  token={token}
                  user={user}
                  onRequireAuth={() => setAuthOpen(true)}
                  embedded
                />
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* Subtle Evaluator Footer Link (Zero clutter in main fan UI) */}
      <footer className="mx-auto mt-8 max-w-6xl px-4 text-center">
        <button
          type="button"
          onClick={() => setInspectorOpen(true)}
          className="text-[11px] font-medium text-[#6B7280] underline decoration-[#D1D5DB] underline-offset-4 transition hover:text-[#006B54] hover:decoration-[#006B54]"
        >
          Under the Hood (System Inspector)
        </button>
      </footer>

      <FloatingReactions bubbles={bubbles} />

      <AskDrawer
        matchId={match.id}
        open={askOpen}
        onClose={() => setAskOpen(false)}
        onGroundingProof={(proof) => setGroundingProof(proof)}
      />

      <EvaluatorDrawer
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        status={socket.status}
        instanceId={socket.instanceId}
        lastLatencyMs={socket.lastLatencyMs}
        lastSeq={match.lastSeq}
        reconnectCount={socket.reconnectCount}
        replayedCount={replayedSeqs.size}
        dropCountdownSec={socket.dropCountdownSec}
        onSimulateDrop={() => socket.simulateDrop(5000)}
        groundingProof={groundingProof}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
