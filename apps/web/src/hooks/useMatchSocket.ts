"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactionEmoji, WSServerEvent } from "@krikbuzz/shared";
import { WS_URL } from "@/lib/api";

export type ConnectionState = "connecting" | "live" | "reconnecting" | "offline";

interface UseMatchSocketOptions {
  matchId: string;
  initialSince: number;
  enabled?: boolean;
  onEvent: (event: WSServerEvent, meta: { isReplayCatchup: boolean }) => void;
}

export function useMatchSocket({
  matchId,
  initialSince,
  enabled = true,
  onEvent,
}: UseMatchSocketOptions) {
  const [status, setStatus] = useState<ConnectionState>("connecting");
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [reconnectCount, setReconnectCount] = useState(0);
  const [instanceId, setInstanceId] = useState<string | null>(null);
  const [dropCountdownSec, setDropCountdownSec] = useState<number>(0);

  const lastSeqRef = useRef<number>(initialSince);
  const wsRef = useRef<WebSocket | null>(null);
  const connectFnRef = useRef<(() => void) | null>(null);
  const replayWindowUntilRef = useRef<number>(0);
  const manualDropActiveRef = useRef<boolean>(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    if (initialSince > lastSeqRef.current) {
      lastSeqRef.current = initialSince;
    }
  }, [initialSince]);

  useEffect(() => {
    if (!enabled) return;

    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let attempt = 0;

    const connect = () => {
      if (cancelled || manualDropActiveRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }

      setStatus(attempt === 0 ? "connecting" : "reconnecting");
      const url = `${WS_URL}?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        scheduleReconnect();
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        if (attempt > 0) {
          setReconnectCount((c) => c + 1);
          // Tag balls arriving immediately after reconnect (for up to 1.8s) if they are catch-up replays
          replayWindowUntilRef.current = Date.now() + 1800;
        }
        attempt = 0;
        setStatus("live");
      };

      ws.onmessage = (msg) => {
        try {
          const event = JSON.parse(String(msg.data)) as WSServerEvent;
          if (event.type === "snapshot") {
            if (event.instanceId) {
              setInstanceId(event.instanceId);
            }
          }
          let isReplayCatchup = false;
          if (event.type === "ball") {
            if (event.seq <= lastSeqRef.current) return;
            lastSeqRef.current = event.seq;
            if (typeof event.serverTs === "number") {
              const delta = Math.max(0, Date.now() - event.serverTs);
              // Replayed balls from DB carry fresh serverTs when mapped on server, so detect window too
              isReplayCatchup = Date.now() <= replayWindowUntilRef.current;
              setLastLatencyMs(delta);
            }
          }
          onEventRef.current(event, { isReplayCatchup });
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        if (cancelled || manualDropActiveRef.current) return;
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setStatus("offline");
        } else {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const scheduleReconnect = () => {
      if (cancelled || manualDropActiveRef.current) return;
      setStatus("reconnecting");
      attempt += 1;
      const delay = Math.min(8000, 400 * Math.pow(1.6, attempt));
      reconnectTimer = setTimeout(connect, delay);
    };

    connectFnRef.current = () => {
      attempt = 1;
      connect();
    };

    const handleOnline = () => {
      if (!cancelled && !manualDropActiveRef.current) {
        attempt = 1;
        connect();
      }
    };
    const handleOffline = () => {
      if (!cancelled) {
        setStatus("offline");
        wsRef.current?.close();
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    connect();

    return () => {
      cancelled = true;
      connectFnRef.current = null;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [matchId, enabled]);

  const sendReaction = useCallback((emoji: ReactionEmoji) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ type: "reaction", emoji }));
    return true;
  }, []);

  /**
   * Intentionally closes the WebSocket for `durationMs`, showing OFFLINE · CACHED,
   * then reconnects with `?since=<lastSeq>` to demonstrate ordered gap-free replay.
   */
  const simulateDrop = useCallback((durationMs = 5000) => {
    if (manualDropActiveRef.current) return;
    manualDropActiveRef.current = true;
    setStatus("offline");
    wsRef.current?.close();

    const totalSec = Math.max(1, Math.ceil(durationMs / 1000));
    setDropCountdownSec(totalSec);

    let remaining = totalSec;
    const tick = setInterval(() => {
      remaining -= 1;
      setDropCountdownSec(Math.max(0, remaining));
      if (remaining <= 0) {
        clearInterval(tick);
      }
    }, 1000);

    setTimeout(() => {
      manualDropActiveRef.current = false;
      setDropCountdownSec(0);
      replayWindowUntilRef.current = Date.now() + 2200;
      connectFnRef.current?.();
    }, durationMs);
  }, []);

  return {
    status,
    lastLatencyMs,
    reconnectCount,
    instanceId,
    dropCountdownSec,
    sendReaction,
    simulateDrop,
    getLastSeq: () => lastSeqRef.current,
  };
}
