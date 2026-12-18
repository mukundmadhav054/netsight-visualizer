import { useEffect, useMemo, useState } from "react";
import { selectNodeById, useGraphStore } from "../store/graphStore";
import { kShortestPaths } from "../utils/pathfinding";
import { Badge, Button, Card, EmptyState, Stat, TextInput } from "./DesignSystem";

export default function NodeInspector({
  nodeId,
  onRemoteFault,
  onRemoteRecover
}: {
  nodeId: string | null;
  onRemoteFault?: (id: string) => void;
  onRemoteRecover?: (id: string) => void;
}) {
  const liveNode = useGraphStore(nodeId ? selectNodeById(nodeId) : () => undefined);
  const liveNodes = useGraphStore((s) => s.nodes);
  const liveLinks = useGraphStore((s) => s.links);
  const timeline = useGraphStore((s) => s.timeline);
  const replayIndex = useGraphStore((s) => s.replayIndex);
  const frame = replayIndex !== null ? timeline[replayIndex] : undefined;
  const nodes = frame ? frame.nodes : liveNodes;
  const links = frame ? frame.links : liveLinks;
  const node = nodeId && frame ? frame.nodes[nodeId] : liveNode;
  const selectNode = useGraphStore((s) => s.selectNode);
  const setNodeStatus = useGraphStore((s) => s.setNodeStatus);
  const toggleBlastFault = useGraphStore((s) => s.toggleBlastFault);
  const removeBlastFault = useGraphStore((s) => s.removeBlastFault);
  const blastFaultIds = useGraphStore((s) => s.blastFaultIds);
  const setRouteTarget = useGraphStore((s) => s.setRouteTarget);
  const [target, setTarget] = useState("");

  useEffect(() => {
    setRouteTarget(target && nodes[target] ? target : null);
  }, [target, nodes, setRouteTarget]);

  const routes = useMemo(() => {
    if (!nodeId || !target || !nodes[target]) return [];
    return kShortestPaths(nodes, links, nodeId, target, 2, new Set(blastFaultIds));
  }, [nodeId, target, nodes, links, blastFaultIds]);

  if (!nodeId || !node) {
    return (
      <Card title="Node Inspector">
        <EmptyState message="Select a node on the canvas or press Cmd+K to inspect." />
      </Card>
    );
  }

  const isBlasted = blastFaultIds.includes(node.id);
  const primary = routes[0];
  const backup = routes[1];

  return (
    <Card
      title={node.label}
      rightSlot={
        <Badge
          tone={
            isBlasted || node.status === "down"
              ? "bad"
              : node.status === "degraded"
                ? "warn"
                : "ok"
          }
        >
          {isBlasted ? "blast-down" : node.status}
        </Badge>
      }
    >
      <p className="mb-2 text-[11px] text-slate-500 dark:text-slate-400">
        {node.kind === "router"
          ? "Core Spine Router · Tier 0"
          : node.kind === "switch"
            ? "Dual-Homed Leaf Switch · Tier 1"
            : "Edge Host · Tier 2"}
      </p>
      <dl className="grid grid-cols-3 gap-2">
        <Stat label="Kind" value={node.kind} />
        <Stat label="Load" value={`${Math.round(node.load * 100)}%`} />
        <Stat
          label="Latency"
          value={`${Math.round(node.latencyMs ?? 8 + node.load * 30)}ms`}
        />
      </dl>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <Button
          variant="danger"
          ariaLabel="Simulate node failure"
          onClick={() => { setNodeStatus(node.id, "down"); onRemoteFault?.(node.id); }}
        >
          Fail node
        </Button>
        <Button
          variant="secondary"
          ariaLabel="Recover node"
          onClick={() => { setNodeStatus(node.id, "healthy"); removeBlastFault(node.id); onRemoteRecover?.(node.id); }}
        >
          Recover
        </Button>
        <Button
          variant="indigo"
          ariaLabel="Toggle blast radius cut"
          onClick={() => toggleBlastFault(node.id)}
        >
          {isBlasted ? "Uncut" : "Blast Cut"}
        </Button>
        <Button variant="secondary" ariaLabel="Clear selection" onClick={() => selectNode(null)}>
          Clear
        </Button>
      </div>
      <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
        <label htmlFor="route-target" className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          OSPF / ECMP Path Trace (target node id)
        </label>
        <TextInput
          id="route-target"
          value={target}
          onChange={(e) => setTarget(e.target.value.trim())}
          placeholder="e.g. host-088 or sw-014"
          className="mt-1"
        />
        {target && nodes[target] && (
          <div className="mt-2 space-y-1.5" aria-live="polite">
            {primary && primary.path.length > 0 ? (
              <>
                <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/30 p-2">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-cyan-300">
                    <span>PRIMARY OSPF PATH</span>
                    <span>cost {primary.cost.toFixed(0)}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
                    {primary.path.map((hop, idx) => (
                      <span key={`${hop}-${idx}`} className="flex items-center gap-1">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-slate-100">
                          {hop}
                        </span>
                        {idx < primary.path.length - 1 && <span className="text-cyan-400">→</span>}
                      </span>
                    ))}
                  </div>
                </div>
                {backup && backup.path.length > 0 && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-2">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-amber-300">
                      <span>ECMP FAILOVER BACKUP</span>
                      <span>cost {backup.cost.toFixed(0)}</span>
                    </div>
                    <p className="mt-1 font-mono text-[10px] text-slate-300">
                      {backup.path.join(" → ")}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs text-red-400">
                No route — target unreachable under current failures.
              </p>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
