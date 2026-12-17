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
  const closedRef = useRef(false);

  const sendCommand = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  useEffect(() => {
    closedRef.current = false;

    const flush = () => {
      if (useGraphStore.getState().isPaused) return;
      if (bufferRef.current.length === 0) return;
      const batch = bufferRef.current.splice(0, bufferRef.current.length);
      batch.sort((a, b) => a.seq - b.seq);
      for (const d of batch) applyDelta(d);
      setBuffered(0);
    };

    const connect = () => {
      if (closedRef.current) return;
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
        attemptRef.current = 0;
        setStatus("open");
        ws.send(JSON.stringify({ type: "ping", clientTs: Date.now() }));
        if (pingRef.current !== null) window.clearInterval(pingRef.current);
        pingRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", clientTs: Date.now() }));
          }
        }, 4000);
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            delta?: GraphDelta;
            clientTs?: number;
            ts?: number;
          };
          if (msg.type === "pong") {
            const origin = typeof msg.clientTs === "number" ? msg.clientTs : msg.ts;
            if (typeof origin === "number") {
              setWsRtt(Math.max(1, Math.round(Date.now() - origin)));
            }
            return;
          }
          if (msg.type === "snapshot" && msg.delta) {
            bufferRef.current = [];
            setBuffered(0);
            replaceSnapshot(msg.delta, Boolean((msg as { resetFaults?: boolean }).resetFaults));
          } else if (msg.type === "delta" && msg.delta) {
            if (bufferRef.current.length >= 200) {
              bufferRef.current.splice(0, bufferRef.current.length - 199);
            }
            bufferRef.current.push(msg.delta);
            setBuffered(bufferRef.current.length);
          }
        } catch {
          // Ignore malformed WS frames.
        }
      };

      ws.onclose = () => {
        if (pingRef.current !== null) {
          window.clearInterval(pingRef.current);
          pingRef.current = null;
        }
        if (closedRef.current) {
          setStatus("closed");
          return;
        }
        schedule();
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    const schedule = () => {
      const delay = backoff(attemptRef.current, baseDelayMs, maxDelayMs);
      attemptRef.current += 1;
      setStatus("reconnecting");
      window.setTimeout(() => {
        if (!closedRef.current) connect();
      }, delay);
    };

    connect();
    timerRef.current = window.setInterval(flush, flushIntervalMs);

    return () => {
      closedRef.current = true;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (pingRef.current !== null) window.clearInterval(pingRef.current);
      wsRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  return { status, buffered, sendCommand };
}
