import { useMemo, useState } from "react";
import { selectNodeById, useGraphStore } from "../store/graphStore";
import { Card, EmptyState, Progress } from "./DesignSystem";

/** Multi-series SVG telemetry chart powered by the live 60-tick ring buffer. */
export default function TelemetryGraph({ nodeId }: { nodeId: string | null }) {
  const liveNode = useGraphStore(nodeId ? selectNodeById(nodeId) : () => undefined);
  const series = useGraphStore((s) => (nodeId ? s.history[nodeId] ?? [] : []));
  const timeline = useGraphStore((s) => s.timeline);
  const replayIndex = useGraphStore((s) => s.replayIndex);
  const frame = replayIndex !== null ? timeline[replayIndex] : undefined;
  const node = nodeId && frame ? frame.nodes[nodeId] : liveNode;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const samples = useMemo(() => {
    if (!node) return [];
    const scoped = frame ? series.filter((p) => p.seq <= frame.seq) : series;
    if (scoped.length >= 2) return scoped;
    return [
      {
        seq: 0,
        ts: node.updatedAt,
        load: node.load,
        latencyMs: node.latencyMs ?? Math.round(8 + node.load * 30),
        status: node.status
      },
      {
        seq: 1,
        ts: node.updatedAt + 1000,
        load: node.load,
        latencyMs: node.latencyMs ?? Math.round(8 + node.load * 30),
        status: node.status
      }
    ];
  }, [node, series, frame]);

  if (!node) {
    return (
      <Card title="Telemetry (Ring Buffer)">
        <EmptyState message="No node selected." />
      </Card>
    );
  }

  const W = 280;
  const H = 96;
  const loadPath = samples
    .map((p, i) => {
      const x = (i / Math.max(1, samples.length - 1)) * W;
      const y = H - 8 - Math.max(0, Math.min(1, p.load)) * (H - 18);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const latPath = samples
    .map((p, i) => {
      const x = (i / Math.max(1, samples.length - 1)) * W;
      const normLat = Math.max(0, Math.min(1, p.latencyMs / 100));
      const y = H - 8 - normLat * (H - 18);
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const activeSample =
    hoverIdx !== null && samples[hoverIdx] ? samples[hoverIdx] : samples[samples.length - 1];

  return (
    <Card
      title={`Telemetry — ${node.label}`}
      rightSlot={
        <span className="text-[10px] text-slate-400">
          {samples.length} ticks
        </span>
      }
    >
      <div className="mb-1 flex items-center justify-between text-[10px]">
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-sky-400">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            Load {Math.round((activeSample?.load ?? node.load) * 100)}%
          </span>
          <span className="inline-flex items-center gap-1 text-violet-400">
            <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
            Latency {Math.round(activeSample?.latencyMs ?? node.latencyMs ?? 12)}ms
          </span>
        </span>
        {activeSample && (
          <span className="font-mono text-slate-400">seq #{activeSample.seq}</span>
        )}
      </div>
      <svg
        width="100%"
        height="96"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Load history for ${node.label}, current load ${Math.round(node.load * 100)} percent`}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          setHoverIdx(Math.round(ratio * (samples.length - 1)));
        }}
        className="rounded-lg bg-slate-100/80 dark:bg-slate-950/70"
      >
        <line x1="0" y1="24" x2={W} y2="24" stroke="rgba(148,163,184,0.15)" strokeDasharray="3 3" />
        <line x1="0" y1="54" x2={W} y2="54" stroke="rgba(148,163,184,0.15)" strokeDasharray="3 3" />
        <path d={loadPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
        <path d={latPath} fill="none" stroke="#a78bfa" strokeWidth="1.6" strokeDasharray="4 2" />
      </svg>
      <div className="mt-2">
        <Progress value={node.load * 100} label={`Current load ${node.label}`} />
      </div>
    </Card>
  );
}
