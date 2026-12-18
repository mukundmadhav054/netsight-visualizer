import { useCallback, useEffect, useRef, useState } from "react";
import { useGraphStore, type GraphDelta } from "../store/graphStore";

export type StreamStatus = "connecting" | "open" | "reconnecting" | "closed";

export interface StreamOptions {
  flushIntervalMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export function backoff(attempt: number, baseMs = 250, maxMs = 15000): number {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, attempt));
  const jitter = Math.random() * 0.25 * exp;
  return Math.round(exp + jitter);
}

export function useTopologyStream(url: string, opts: StreamOptions = {}) {
  const { flushIntervalMs = 200, baseDelayMs = 250, maxDelayMs = 15000 } = opts;
  const applyDelta = useGraphStore((s) => s.applyDelta);
  const replaceSnapshot = useGraphStore((s) => s.replaceSnapshot);
  const setWsRtt = useGraphStore((s) => s.setWsRtt);
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [buffered, setBuffered] = useState(0);
  const bufferRef = useRef<GraphDelta[]>([]);
  const attemptRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const pingRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const sendCommand = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    let active = true;
    let retryTimer: number | null = null;
    let resyncPending = false;

    const flush = () => {
      if (!active) return;
      if (useGraphStore.getState().isPaused) return;
      if (bufferRef.current.length === 0) return;
      const batch = bufferRef.current.splice(0, bufferRef.current.length);
      batch.sort((a, b) => a.seq - b.seq);
      for (const d of batch) applyDelta(d);
      setBuffered(0);
    };

    const schedule = () => {
      if (!active) return;
      const delay = backoff(attemptRef.current, baseDelayMs, maxDelayMs);
      attemptRef.current += 1;
      setStatus("reconnecting");
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (active) connect();
      }, delay);
    };

    const connect = () => {
      if (!active) return;
      setStatus(attemptRef.current === 0 ? "connecting" : "reconnecting");
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        schedule();
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        resyncPending = false;
        setStatus("open");
        ws.send(JSON.stringify({ type: "ping", clientTs: Date.now() }));
        if (pingRef.current !== null) window.clearInterval(pingRef.current);
        pingRef.current = window.setInterval(() => {
          if (active && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", clientTs: Date.now() }));
          }
        }, 4000);
      };

      ws.onmessage = (ev) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            delta?: GraphDelta;
            clientTs?: number;
            ts?: number;
            resetFaults?: boolean;
            resetGeneration?: number;
          };
          if (msg.type === "pong") {
            const origin = typeof msg.clientTs === "number" ? msg.clientTs : msg.ts;
            if (typeof origin === "number") {
              setWsRtt(Math.max(1, Math.round(Date.now() - origin)));
            }
            return;
          }
          if (msg.type === "snapshot" && msg.delta) {
            resyncPending = false;
            bufferRef.current = [];
            setBuffered(0);
            replaceSnapshot(msg.delta, Boolean(msg.resetFaults), msg.resetGeneration);
          } else if (msg.type === "delta" && msg.delta) {
            if (bufferRef.current.length >= 200) {
              if (!resyncPending) {
                resyncPending = true;
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: "resync" }));
                } else {
                  ws.close();
                }
              }
              return;
            }
            bufferRef.current.push(msg.delta);
            setBuffered(bufferRef.current.length);
          }
        } catch {
          // Ignore malformed WS frames.
        }
      };

      ws.onclose = () => {
        if (!active) return;
        if (pingRef.current !== null) {
          window.clearInterval(pingRef.current);
          pingRef.current = null;
        }
        schedule();
      };

      ws.onerror = () => {
        if (!active) return;
        ws.close();
      };
    };

    connect();
    timerRef.current = window.setInterval(flush, flushIntervalMs);

    return () => {
      active = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (pingRef.current !== null) window.clearInterval(pingRef.current);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return { status, buffered, sendCommand };
}
