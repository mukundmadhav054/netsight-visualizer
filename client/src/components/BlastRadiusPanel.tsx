import { useMemo } from "react";
import { useGraphStore, type StatusFilter } from "../store/graphStore";
import { computeBlastRadius } from "../utils/pathfinding";
import { Badge, Button, Card } from "./DesignSystem";

export default function BlastRadiusPanel({
  onRemoteFault,
  onRemoteReset
}: {
  onRemoteFault?: (id: string) => void;
  onRemoteReset?: () => void;
}) {
  const liveNodes = useGraphStore((s) => s.nodes);
  const liveLinks = useGraphStore((s) => s.links);
  const timeline = useGraphStore((s) => s.timeline);
  const replayIndex = useGraphStore((s) => s.replayIndex);
  const frame = replayIndex !== null ? timeline[replayIndex] : undefined;
  const nodes = frame ? frame.nodes : liveNodes;
  const links = frame ? frame.links : liveLinks;
  const statusFilter = useGraphStore((s) => s.statusFilter);
  const setStatusFilter = useGraphStore((s) => s.setStatusFilter);
  const blastFaultIds = useGraphStore((s) => s.blastFaultIds);
  const toggleBlastFault = useGraphStore((s) => s.toggleBlastFault);
  const clearBlastFaults = useGraphStore((s) => s.clearBlastFaults);
  const edgeRenderMode = useGraphStore((s) => s.edgeRenderMode);
  const setEdgeRenderMode = useGraphStore((s) => s.setEdgeRenderMode);

  const counts = useMemo(() => {
    let all = 0;
    let healthy = 0;
    let degraded = 0;
    let down = 0;
    for (const n of Object.values(nodes)) {
      all += 1;
      if (n.status === "healthy") healthy += 1;
      else if (n.status === "degraded") degraded += 1;
      else down += 1;
    }
    return { all, healthy, degraded, down };
  }, [nodes]);

  const report = useMemo(() => {
    if (blastFaultIds.length === 0) return null;
    return computeBlastRadius(nodes, links, blastFaultIds);
  }, [nodes, links, blastFaultIds]);

  const filters: { key: StatusFilter; label: string; count: number }[] = [
    { key: "all", label: "All", count: counts.all },
    { key: "healthy", label: "Healthy", count: counts.healthy },
    { key: "degraded", label: "Degraded", count: counts.degraded },
    { key: "down", label: "Down", count: counts.down }
  ];

  const simulateSpineCut = () => {
    const nextCore = ["core-2", "core-3", "core-0"].find(
      (id) => nodes[id] && !blastFaultIds.includes(id)
    );
    if (nextCore) {
      toggleBlastFault(nextCore);
      onRemoteFault?.(nextCore);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <Card title="Node Filters">
        <div className="flex flex-col gap-1.5">
          {filters.map((f) => {
            const active = statusFilter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setStatusFilter(f.key)}
                className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                  active
                    ? "border border-sky-500/50 bg-sky-500/15 text-sky-300"
                    : "border border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800/80"
                }`}
              >
                <span>{f.label}</span>
                <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                  {f.count}
                </span>
              </button>
            );
          })}
        </div>
      </Card>

      <Card title="Blast Radius Simulator">
        <div className="flex flex-col gap-2">
          <Button variant="indigo" onClick={simulateSpineCut}>
            Simulate Spine Cut
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              clearBlastFaults();
              onRemoteReset?.();
            }}
          >
            Reset Faults
          </Button>
        </div>

        {report ? (
          <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-950/25 p-2.5 text-[11px]">
            <div className="flex items-center justify-between">
              <Badge tone={report.orphanedNodeIds.length === 0 ? "ok" : "bad"}>
                {report.orphanedNodeIds.length === 0 ? "ECMP active" : `${report.orphanedNodeIds.length} orphaned`}
              </Badge>
              <span className="font-mono text-slate-300">
                {report.failedNodeIds.join(", ")}
              </span>
            </div>
            <p className="mt-1.5 text-slate-300">
              {report.impactedLinkIds.length} impacted links · {report.ecmpProtectedCount} switches rerouted
            </p>
          </div>
        ) : (
          <p className="mt-2.5 text-[11px] text-slate-400">
            Test Clos dual-homing resilience by cutting spine nodes without partitioning leaf switches.
          </p>
        )}

        <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5 text-[11px] dark:border-slate-800">
          <span className="text-slate-400">Edge Engine</span>
          <button
            type="button"
            onClick={() => setEdgeRenderMode(edgeRenderMode === "canvas" ? "svg" : "canvas")}
            className="rounded border border-slate-700 bg-slate-950/80 px-2 py-0.5 font-mono text-[10px] text-sky-300 hover:border-sky-500"
          >
            {edgeRenderMode === "canvas" ? "Canvas 60fps" : "SVG DOM"}
          </button>
        </div>
      </Card>
    </div>
  );
}
