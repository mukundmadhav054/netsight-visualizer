import { memo, useEffect, useMemo, useRef } from "react";
import ReactFlow, {
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  useReactFlow,
  useStore as useFlowStore,
  useViewport,
  type Edge,
  type Node,
  type NodeTypes
} from "reactflow";
import { useGraphStore, type TopoLink, type TopoNode } from "../store/graphStore";
import { computeBlastRadius, kShortestPaths } from "../utils/pathfinding";

function SwitchGlyph() {
  return (
    <svg width="24" height="24" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="3" y="6" width="22" height="16" rx="4" fill="#0ea5e9" fillOpacity="0.22" stroke="#38bdf8" strokeWidth="1.8" />
      <circle cx="9" cy="14" r="1.8" fill="#38bdf8" />
      <circle cx="14" cy="14" r="1.8" fill="#38bdf8" />
      <circle cx="19" cy="14" r="1.8" fill="#38bdf8" />
    </svg>
  );
}

function RouterGlyph() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="10.5" fill="#8b5cf6" fillOpacity="0.24" stroke="#a78bfa" strokeWidth="1.8" />
      <path d="M7.5 14h13M14 7.5v13" stroke="#c4b5fd" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function HostGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="6" y="4" width="16" height="12" rx="2.5" fill="#10b981" fillOpacity="0.22" stroke="#34d399" strokeWidth="1.8" />
      <path d="M10 21h8M14 16v5" stroke="#34d399" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

const statusRing: Record<string, string> = {
  healthy: "border-emerald-500/80",
  degraded: "border-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.35)]",
  down: "border-red-500 shadow-[0_0_14px_rgba(239,68,68,0.45)]"
};

interface DeviceNodeData {
  label: string;
  kind: string;
  status: string;
  load: number;
  dimmed?: boolean;
  blasted?: boolean;
}

const DeviceNode = memo(function DeviceNode({
  data,
  selected
}: {
  data: DeviceNodeData;
  selected?: boolean;
}) {
  const zoom = useFlowStore((s) => s.transform[2]);
  const compact = zoom < 0.45;
  const effectiveStatus = data.blasted ? "down" : data.status;

  if (compact) {
    const dotColor =
      effectiveStatus === "down"
        ? "bg-red-500"
        : effectiveStatus === "degraded"
          ? "bg-amber-400"
          : data.kind === "router"
            ? "bg-violet-400"
            : data.kind === "switch"
              ? "bg-sky-400"
              : "bg-emerald-400";
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={`${data.kind} ${data.label}, status ${effectiveStatus}`}
        className={`flex h-5 w-5 items-center justify-center rounded-full border-2 bg-slate-950 ${
          statusRing[effectiveStatus] ?? "border-slate-600"
        } ${selected ? "ring-2 ring-sky-400" : ""} ${data.dimmed ? "opacity-25" : ""}`}
      >
        <Handle type="target" position={Position.Top} className="!opacity-0" />
        <span className={`h-2.5 w-2.5 rounded-full ${dotColor}`} />
        <Handle type="source" position={Position.Bottom} className="!opacity-0" />
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${data.kind} ${data.label}, status ${effectiveStatus}`}
      className={`flex min-w-[78px] flex-col items-center rounded-xl border-2 bg-white/95 px-2 py-1.5 backdrop-blur-sm transition-opacity dark:bg-slate-900/95 ${
        statusRing[effectiveStatus] ?? "border-slate-600"
      } ${selected ? "ring-2 ring-sky-400 ring-offset-1 ring-offset-slate-950" : ""} ${
        data.dimmed ? "opacity-25" : ""
      }`}
    >
      <Handle type="target" position={Position.Top} className="!h-1.5 !w-1.5 !bg-sky-400" />
      {data.kind === "switch" ? (
        <SwitchGlyph />
      ) : data.kind === "router" ? (
        <RouterGlyph />
      ) : (
        <HostGlyph />
      )}
      <span className="mt-1 max-w-[84px] truncate text-[10px] font-medium text-slate-800 dark:text-slate-100">
        {data.label}
      </span>
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
        <div
          className={`h-full ${
            data.load > 0.78 ? "bg-amber-400" : data.kind === "router" ? "bg-violet-400" : "bg-sky-400"
          }`}
          style={{ width: `${Math.round(data.load * 100)}%` }}
        />
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-1.5 !w-1.5 !bg-sky-400" />
    </div>
  );
});

const nodeTypes: NodeTypes = {
  device: DeviceNode
};

function CanvasEdgeOverlay({
  nodesById,
  linksById,
  failedSet,
  primaryLinkIds,
  backupLinkIds
}: {
  nodesById: Record<string, TopoNode>;
  linksById: Record<string, TopoLink>;
  failedSet: Set<string>;
  primaryLinkIds: Set<string>;
  backupLinkIds: Set<string>;
}) {
  const viewport = useViewport();
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(0);

  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    let raf = 0;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const parent = canvas.parentElement;
      if (parent) {
        if (canvas.width !== parent.clientWidth || canvas.height !== parent.clientHeight) {
          canvas.width = parent.clientWidth;
          canvas.height = parent.clientHeight;
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.save();
      ctx.translate(viewport.x, viewport.y);
      ctx.scale(viewport.zoom, viewport.zoom);

      const hasPaths = primaryLinkIds.size > 0 || backupLinkIds.size > 0;
      const t = phaseRef.current;

      for (const l of Object.values(linksById)) {
        const a = nodesById[l.source];
        const b = nodesById[l.target];
        if (!a || !b) continue;
        const ax = a.x + (a.width ?? 82) / 2;
        const ay = a.y + (a.height ?? 56) / 2;
        const bx = b.x + (b.width ?? 82) / 2;
        const by = b.y + (b.height ?? 56) / 2;

        const isFailed =
          l.status === "down" ||
          a.status === "down" ||
          b.status === "down" ||
          failedSet.has(l.source) ||
          failedSet.has(l.target);
        const isPrimary = primaryLinkIds.has(l.id);
        const isBackup = backupLinkIds.has(l.id);

        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);

        if (isFailed) {
          ctx.setLineDash([6, 5]);
          ctx.strokeStyle = "rgba(239, 68, 68, 0.85)";
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (isPrimary) {
          ctx.strokeStyle = "rgba(34, 211, 238, 0.95)";
          ctx.lineWidth = 3.2;
          ctx.stroke();
          const p = (t % 100) / 100;
          const px = ax + (bx - ax) * p;
          const py = ay + (by - ay) * p;
          ctx.beginPath();
          ctx.arc(px, py, 3.6, 0, Math.PI * 2);
          ctx.fillStyle = "#67e8f9";
          ctx.fill();
        } else if (isBackup) {
          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = "rgba(251, 191, 36, 0.95)";
          ctx.lineWidth = 2.6;
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          const alpha = hasPaths ? 0.14 : 0.25 + l.utilization * 0.45;
          ctx.strokeStyle =
            l.utilization > 0.75
              ? `rgba(245, 158, 11, ${Math.min(0.9, alpha + 0.25)})`
              : `rgba(56, 189, 248, ${alpha})`;
          ctx.lineWidth = l.utilization > 0.75 ? 2.1 : 1 + l.utilization * 1.4;
          ctx.stroke();
        }
      }
      ctx.restore();

      if (hasPaths) {
        phaseRef.current = (phaseRef.current + 1.6) % 100;
        raf = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
  }, [nodesById, linksById, failedSet, primaryLinkIds, backupLinkIds, viewport]);

  return (
    <canvas
      ref={overlayRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0"
    />
  );
}

function FocusController({ nodes }: { nodes: Record<string, TopoNode> }) {
  const focusReq = useGraphStore((s) => s.focusNodeRequest);
  const clearFocusRequest = useGraphStore((s) => s.clearFocusRequest);
  const handledNonceRef = useRef<number | null>(null);
  const { setCenter } = useReactFlow();

  useEffect(() => {
    if (!focusReq || handledNonceRef.current === focusReq.nonce) return;
    const node = nodes[focusReq.id];
    if (!node) return;
    handledNonceRef.current = focusReq.nonce;
    setCenter(node.x + 40, node.y + 30, { zoom: 1.15, duration: 450 });
    clearFocusRequest();
  }, [focusReq, nodes, setCenter, clearFocusRequest]);

  return null;
}

export default function TopologyCanvas({ dark = true }: { dark?: boolean }) {
  const liveNodes = useGraphStore((s) => s.nodes);
  const liveLinks = useGraphStore((s) => s.links);
  const timeline = useGraphStore((s) => s.timeline);
  const replayIndex = useGraphStore((s) => s.replayIndex);
  const selectNode = useGraphStore((s) => s.selectNode);
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const routeTargetId = useGraphStore((s) => s.routeTargetId);
  const statusFilter = useGraphStore((s) => s.statusFilter);
  const kindFilter = useGraphStore((s) => s.kindFilter);
  const blastFaultIds = useGraphStore((s) => s.blastFaultIds);
  const edgeRenderMode = useGraphStore((s) => s.edgeRenderMode);
  const applyNodeChanges = useGraphStore((s) => s.applyNodeChanges);

  const activeFrame = replayIndex !== null ? timeline[replayIndex] : undefined;
  const nodesById = activeFrame ? activeFrame.nodes : liveNodes;
  const linksById = activeFrame ? activeFrame.links : liveLinks;

  const failedSet = useMemo(() => new Set(blastFaultIds), [blastFaultIds]);

  const blast = useMemo(() => {
    if (blastFaultIds.length === 0) return null;
    return computeBlastRadius(nodesById, linksById, blastFaultIds);
  }, [nodesById, linksById, blastFaultIds]);

  const pathSet = useMemo(() => {
    if (!selectedNodeId || !routeTargetId || !nodesById[selectedNodeId] || !nodesById[routeTargetId]) {
      return { primary: new Set<string>(), backup: new Set<string>(), pathNodes: new Set<string>() };
    }
    const paths = kShortestPaths(nodesById, linksById, selectedNodeId, routeTargetId, 2, failedSet);
    const primary = new Set(paths[0]?.linkIds ?? []);
    const backup = new Set(paths[1]?.linkIds ?? []);
    const pathNodes = new Set<string>([
      ...(paths[0]?.path ?? []),
      ...(paths[1]?.path ?? [])
    ]);
    return { primary, backup, pathNodes };
  }, [nodesById, linksById, selectedNodeId, routeTargetId, failedSet]);

  const orphanedSet = useMemo(() => new Set(blast?.orphanedNodeIds ?? []), [blast]);

  const nodeIds = useMemo(() => Object.keys(nodesById), [nodesById]);
  const nodeCacheRef = useRef(
    new Map<
      string,
      {
        entity: TopoNode;
        selected: boolean;
        dimmed: boolean;
        blasted: boolean;
        wrapper: Node;
      }
    >()
  );

  const flowNodes: Node[] = useMemo(() => {
    const cache = nodeCacheRef.current;
    const out: Node[] = [];
    const hasPathHighlight = pathSet.pathNodes.size > 0;

    for (const id of nodeIds) {
      const n = nodesById[id];
      if (!n) continue;
      const sel = id === selectedNodeId;
      const blasted = failedSet.has(id) || orphanedSet.has(id);
      const filterMiss =
        (statusFilter !== "all" && n.status !== statusFilter) ||
        (kindFilter !== "all" && n.kind !== kindFilter);
      const pathMiss = hasPathHighlight && !pathSet.pathNodes.has(id) && !blasted;
      const dimmed = filterMiss || pathMiss;

      const hit = cache.get(id);
      if (
        hit &&
        hit.entity === n &&
        hit.selected === sel &&
        hit.dimmed === dimmed &&
        hit.blasted === blasted
      ) {
        out.push(hit.wrapper);
        continue;
      }
      const wrapper: Node = {
        id,
        type: "device",
        position: { x: n.x, y: n.y },
        data: {
          label: n.label,
          kind: n.kind,
          status: n.status,
          load: n.load,
          dimmed,
          blasted
        },
        width: n.width,
        height: n.height,
        selected: sel,
        ariaLabel: `${n.kind} ${n.label}`
      };
      cache.set(id, { entity: n, selected: sel, dimmed, blasted, wrapper });
      out.push(wrapper);
    }
    if (cache.size !== out.length) {
      const alive = new Set(nodeIds);
      for (const key of Array.from(cache.keys())) {
        if (!alive.has(key)) cache.delete(key);
      }
    }
    return out;
  }, [nodeIds, nodesById, selectedNodeId, statusFilter, kindFilter, failedSet, orphanedSet, pathSet]);

  const flowEdges: Edge[] = useMemo(() => {
    if (edgeRenderMode !== "svg") return [];
    return Object.values(linksById).map((l) => {
      const a = nodesById[l.source];
      const b = nodesById[l.target];
      const isDown =
        l.status === "down" ||
        a?.status === "down" ||
        b?.status === "down" ||
        failedSet.has(l.source) ||
        failedSet.has(l.target);
      return {
        id: l.id,
        source: l.source,
        target: l.target,
        animated: !isDown && (l.utilization > 0.7 || pathSet.primary.has(l.id)),
        style: {
          stroke: isDown
            ? "#ef4444"
            : pathSet.primary.has(l.id)
              ? "#22d3ee"
              : pathSet.backup.has(l.id)
                ? "#fbbf24"
                : "#38bdf8",
          strokeDasharray: isDown ? "6 4" : undefined,
          strokeWidth: isDown ? 2.2 : 1 + l.utilization * 2.5
        }
      };
    });
  }, [edgeRenderMode, linksById, nodesById, failedSet, pathSet]);

  return (
    <div
      className="noc-grid-bg relative h-full min-h-[580px] w-full overflow-hidden rounded-xl"
      role="application"
      aria-label="Network topology canvas. Use Tab to move between nodes."
    >
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        onNodeClick={(_e, n) => selectNode(n.id)}
        onNodesChange={applyNodeChanges}
        fitView
        minZoom={0.18}
        maxZoom={2.2}
        proOptions={{ hideAttribution: true }}
      >
        <Background color={dark ? "#1e293b" : "#94a3b8"} gap={24} />
        <Controls position="bottom-right" />
        <MiniMap
          pannable
          zoomable
          nodeColor={(n) =>
            n.data?.blasted || n.data?.status === "down"
              ? "#ef4444"
              : n.data?.status === "degraded"
                ? "#f59e0b"
                : n.data?.kind === "router"
                  ? "#8b5cf6"
                  : "#38bdf8"
          }
          className="!bg-slate-900/90 !border !border-slate-700"
        />
        {edgeRenderMode === "canvas" && (
          <CanvasEdgeOverlay
            nodesById={nodesById}
            linksById={linksById}
            failedSet={failedSet}
            primaryLinkIds={pathSet.primary}
            backupLinkIds={pathSet.backup}
          />
        )}
        <FocusController nodes={nodesById} />
      </ReactFlow>
    </div>
  );
}
