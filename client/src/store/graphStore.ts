import { create } from "zustand";
import type { NodeChange } from "reactflow";

export type NodeStatus = "healthy" | "degraded" | "down";
export type LinkStatus = "up" | "down";
export type NodeKind = "switch" | "router" | "host";

export interface TopoNode {
  id: string;
  label: string;
  kind: NodeKind;
  x: number;
  y: number;
  status: NodeStatus;
  load: number;
  latencyMs?: number;
  tier?: number;
  updatedAt: number;
  width?: number;
  height?: number;
}

export interface TopoLink {
  id: string;
  source: string;
  target: string;
  weight: number;
  status: LinkStatus;
  utilization: number;
  latencyMs?: number;
  capacityGbps?: number;
}

export interface GraphDelta {
  seq: number;
  nodesUpsert?: TopoNode[];
  nodesRemove?: string[];
  linksUpsert?: TopoLink[];
  linksRemove?: string[];
}

export interface TelemetryPoint {
  seq: number;
  ts: number;
  load: number;
  latencyMs: number;
  status: NodeStatus;
}

export interface TimelineFrame {
  seq: number;
  ts: number;
  hasIncident: boolean;
  nodes: Record<string, TopoNode>;
  links: Record<string, TopoLink>;
}

const MAX_HISTORY_POINTS = 60;
const MAX_TIMELINE_FRAMES = 60;

function topoNodeFieldsEqual(a: TopoNode, b: TopoNode): boolean {
  return (
    a.id === b.id &&
    a.label === b.label &&
    a.kind === b.kind &&
    a.x === b.x &&
    a.y === b.y &&
    a.status === b.status &&
    a.load === b.load &&
    a.latencyMs === b.latencyMs &&
    a.tier === b.tier &&
    a.updatedAt === b.updatedAt
  );
}

function mergeNode(prev: TopoNode | undefined, next: TopoNode): TopoNode {
  if (prev === undefined) return next;
  const width = next.width ?? prev.width;
  const height = next.height ?? prev.height;
  if (topoNodeFieldsEqual(prev, next) && prev.width === width && prev.height === height) {
    return prev;
  }
  return { ...next, width, height };
}

function topoLinkFieldsEqual(a: TopoLink, b: TopoLink): boolean {
  return (
    a.id === b.id &&
    a.source === b.source &&
    a.target === b.target &&
    a.weight === b.weight &&
    a.status === b.status &&
    a.utilization === b.utilization &&
    a.latencyMs === b.latencyMs &&
    a.capacityGbps === b.capacityGbps
  );
}

function mergeLink(prev: TopoLink | undefined, next: TopoLink): TopoLink {
  if (prev === undefined || !topoLinkFieldsEqual(prev, next)) return next;
  return prev;
}

export type StatusFilter = "all" | NodeStatus;
export type KindFilter = "all" | NodeKind;
export type EdgeRenderMode = "canvas" | "svg";

interface GraphState {
  nodes: Record<string, TopoNode>;
  links: Record<string, TopoLink>;
  selectedNodeId: string | null;
  routeTargetId: string | null;
  lastSeq: number;
  history: Record<string, TelemetryPoint[]>;
  timeline: TimelineFrame[];
  isPaused: boolean;
  replayIndex: number | null;
  statusFilter: StatusFilter;
  kindFilter: KindFilter;
  blastFaultIds: string[];
  wsRttMs: number | null;
  edgeRenderMode: EdgeRenderMode;
  commandPaletteOpen: boolean;
  focusNodeRequest: { id: string; nonce: number } | null;
  resetGeneration: number | null;

  upsertNodes: (nodes: TopoNode[]) => void;
  removeNodes: (ids: string[]) => void;
  upsertLinks: (links: TopoLink[]) => void;
  removeLinks: (ids: string[]) => void;
  applyDelta: (delta: GraphDelta) => boolean;
  replaceSnapshot: (delta: GraphDelta, resetFaults?: boolean, resetGeneration?: number) => void;
  removeBlastFault: (id: string) => void;
  clearFocusRequest: () => void;
  applyNodeChanges: (changes: NodeChange[]) => void;
  selectNode: (id: string | null) => void;
  setRouteTarget: (id: string | null) => void;
  setNodeStatus: (id: string, status: NodeStatus) => void;
  setStatusFilter: (filter: StatusFilter) => void;
  setKindFilter: (filter: KindFilter) => void;
  toggleBlastFault: (id: string) => void;
  clearBlastFaults: () => void;
  setPaused: (paused: boolean) => void;
  setReplayIndex: (idx: number | null) => void;
  setWsRtt: (rtt: number | null) => void;
  setEdgeRenderMode: (mode: EdgeRenderMode) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  requestFocusNode: (id: string) => void;
  reset: () => void;
}

export const useGraphStore = create<GraphState>((set, get) => ({
  nodes: {},
  links: {},
  selectedNodeId: null,
  routeTargetId: null,
  lastSeq: -1,
  history: {},
  timeline: [],
  isPaused: false,
  replayIndex: null,
  statusFilter: "all",
  kindFilter: "all",
  blastFaultIds: [],
  wsRttMs: null,
  edgeRenderMode: "canvas",
  commandPaletteOpen: false,
  focusNodeRequest: null,
  resetGeneration: null,

  upsertNodes: (nodes) =>
    set((s) => {
      let next: Record<string, TopoNode> | null = null;
      for (const n of nodes) {
        const cur = (next ?? s.nodes)[n.id];
        const merged = mergeNode(cur, n);
        if (merged !== cur) {
          if (!next) next = { ...s.nodes };
          next[n.id] = merged;
        }
      }
      return next === null ? s : { nodes: next };
    }),

  removeNodes: (ids) =>
    set((s) => {
      const next = { ...s.nodes };
      for (const id of ids) delete next[id];
      return {
        nodes: next,
        selectedNodeId:
          s.selectedNodeId !== null && ids.includes(s.selectedNodeId) ? null : s.selectedNodeId
      };
    }),

  upsertLinks: (links) =>
    set((s) => {
      let next: Record<string, TopoLink> | null = null;
      for (const l of links) {
        const cur = (next ?? s.links)[l.id];
        const merged = mergeLink(cur, l);
        if (merged !== cur) {
          if (!next) next = { ...s.links };
          next[l.id] = merged;
        }
      }
      return next === null ? s : { links: next };
    }),

  removeLinks: (ids) =>
    set((s) => {
      const next = { ...s.links };
      for (const id of ids) delete next[id];
      return { links: next };
    }),

  applyDelta: (delta) => {
    const { lastSeq } = get();
    if (delta.seq <= lastSeq) return false;
    set((s) => {
      let nodes = s.nodes;
      let links = s.links;
      let history = s.history;

      if (delta.nodesUpsert !== undefined && delta.nodesUpsert.length > 0) {
        let next: Record<string, TopoNode> | null = null;
        let nextHist: Record<string, TelemetryPoint[]> | null = null;
        for (const n of delta.nodesUpsert) {
          const cur = (next ?? nodes)[n.id];
          const merged = mergeNode(cur, n);
          if (merged !== cur) {
            if (!next) next = { ...nodes };
            next[n.id] = merged;
            if (!nextHist) nextHist = { ...history };
            const prevSeries = nextHist[n.id] ?? [];
            const point: TelemetryPoint = {
              seq: delta.seq,
              ts: merged.updatedAt || Date.now(),
              load: merged.load,
              latencyMs: merged.latencyMs ?? Math.round(8 + merged.load * 35),
              status: merged.status
            };
            const updated =
              prevSeries.length >= MAX_HISTORY_POINTS
                ? [...prevSeries.slice(1), point]
                : [...prevSeries, point];
            nextHist[n.id] = updated;
          }
        }
        if (next) nodes = next;
        if (nextHist) history = nextHist;
      }

      if (delta.nodesRemove !== undefined && delta.nodesRemove.length > 0) {
        const doomed = delta.nodesRemove.filter((id) => nodes[id] !== undefined);
        if (doomed.length > 0) {
          const next = nodes === s.nodes ? { ...nodes } : nodes;
          for (const id of doomed) delete next[id];
          nodes = next;
        }
      }

      if (delta.linksUpsert !== undefined && delta.linksUpsert.length > 0) {
        let next: Record<string, TopoLink> | null = null;
        for (const l of delta.linksUpsert) {
          const cur = (next ?? links)[l.id];
          const merged = mergeLink(cur, l);
          if (merged !== cur) {
            if (!next) next = { ...links };
            next[l.id] = merged;
          }
        }
        if (next) links = next;
      }

      if (delta.linksRemove !== undefined && delta.linksRemove.length > 0) {
        const doomed = delta.linksRemove.filter((id) => links[id] !== undefined);
        if (doomed.length > 0) {
          const next = links === s.links ? { ...links } : links;
          for (const id of doomed) delete next[id];
          links = next;
        }
      }

      if (nodes === s.nodes && links === s.links) return { lastSeq: delta.seq };

      const hasIncident =
        Object.values(nodes).some((n) => n.status !== "healthy") ||
        Object.values(links).some((l) => l.status === "down");

      const frame: TimelineFrame = {
        seq: delta.seq,
        ts: Date.now(),
        hasIncident,
        nodes,
        links
      };
      const timeline =
        s.timeline.length >= MAX_TIMELINE_FRAMES
          ? [...s.timeline.slice(1), frame]
          : [...s.timeline, frame];

      return { nodes, links, history, timeline, lastSeq: delta.seq };
    });
    return true;
  },

  applyNodeChanges: (changes) => {
    let selected: string | null | undefined;
    const dims = new Map<string, { width: number; height: number }>();
    const moves = new Map<string, { x: number; y: number }>();
    for (const c of changes) {
      if (c.type === "dimensions" && c.dimensions !== undefined) {
        dims.set(c.id, { width: c.dimensions.width, height: c.dimensions.height });
      } else if (c.type === "select") {
        const cur = selected !== undefined ? selected : get().selectedNodeId;
        selected = c.selected ? c.id : cur === c.id ? null : cur;
      } else if (c.type === "position" && c.position !== undefined) {
        moves.set(c.id, { x: c.position.x, y: c.position.y });
      }
    }
    if (dims.size === 0 && selected === undefined && moves.size === 0) return;
    set((s) => {
      const nodes = { ...s.nodes };
      for (const [id, d] of dims) {
        const cur = nodes[id];
        if (cur && (cur.width !== d.width || cur.height !== d.height)) {
          nodes[id] = { ...cur, width: d.width, height: d.height };
        }
      }
      for (const [id, p] of moves) {
        const cur = nodes[id];
        if (cur && (cur.x !== p.x || cur.y !== p.y)) {
          nodes[id] = { ...cur, x: p.x, y: p.y };
        }
      }
      return selected === undefined ? { nodes } : { nodes, selectedNodeId: selected };
    });
  },

  selectNode: (id) => set({ selectedNodeId: id }),
  setRouteTarget: (id) => set({ routeTargetId: id }),

  setNodeStatus: (id, status) =>
    set((s) => {
      const cur = s.nodes[id];
      if (!cur) return s;
      return { nodes: { ...s.nodes, [id]: { ...cur, status } } };
    }),

  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setKindFilter: (kindFilter) => set({ kindFilter }),

  toggleBlastFault: (id) =>
    set((s) => {
      const exists = s.blastFaultIds.includes(id);
      return {
        blastFaultIds: exists
          ? s.blastFaultIds.filter((x) => x !== id)
          : [...s.blastFaultIds, id]
      };
    }),

  removeBlastFault: (id) =>
    set((s) => ({
      blastFaultIds: s.blastFaultIds.filter((x) => x !== id)
    })),

  clearBlastFaults: () => set({ blastFaultIds: [] }),

  setPaused: (isPaused) =>
    set((s) => ({
      isPaused,
      replayIndex: isPaused ? Math.max(0, s.timeline.length - 1) : null
    })),

  setReplayIndex: (replayIndex) => set({ replayIndex }),
  setWsRtt: (wsRttMs) => set({ wsRttMs }),
  setEdgeRenderMode: (edgeRenderMode) => set({ edgeRenderMode }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
  replaceSnapshot: (delta, resetFaults = false, resetGeneration) =>
    set((s) => {
      const nodes: Record<string, TopoNode> = {};
      const links: Record<string, TopoLink> = {};
      for (const n of delta.nodesUpsert ?? []) {
        const prev = s.nodes[n.id];
        nodes[n.id] = prev ? { ...n, width: prev.width, height: prev.height } : n;
      }
      for (const l of delta.linksUpsert ?? []) {
        links[l.id] = l;
      }

      const seqRegressed = s.lastSeq >= 0 && delta.seq < s.lastSeq;
      const shouldResetHistory = resetFaults || seqRegressed;
      const baseHistory: Record<string, TelemetryPoint[]> = shouldResetHistory ? {} : { ...s.history };
      const baseTimeline: TimelineFrame[] = shouldResetHistory ? [] : [...s.timeline];

      for (const n of Object.values(nodes)) {
        const prevSeries = baseHistory[n.id] ?? [];
        const point: TelemetryPoint = {
          seq: delta.seq,
          ts: n.updatedAt || Date.now(),
          load: n.load,
          latencyMs: n.latencyMs ?? Math.round(8 + n.load * 35),
          status: n.status
        };
        const lastPt = prevSeries[prevSeries.length - 1];
        if (lastPt && lastPt.seq === point.seq) {
          baseHistory[n.id] = [...prevSeries.slice(0, -1), point];
        } else {
          baseHistory[n.id] =
            prevSeries.length >= MAX_HISTORY_POINTS
              ? [...prevSeries.slice(1), point]
              : [...prevSeries, point];
        }
      }

      const keepPausedTimeline = s.isPaused && s.replayIndex !== null && !shouldResetHistory;
      let timeline = baseTimeline;
      if (!keepPausedTimeline) {
        const hasIncident =
          Object.values(nodes).some((n) => n.status !== "healthy") ||
          Object.values(links).some((l) => l.status === "down");
        const frame: TimelineFrame = {
          seq: delta.seq,
          ts: Date.now(),
          hasIncident,
          nodes,
          links
        };
        const lastFrame = timeline[timeline.length - 1];
        if (lastFrame && lastFrame.seq === frame.seq) {
          timeline = [...timeline.slice(0, -1), frame];
        } else {
          timeline =
            timeline.length >= MAX_TIMELINE_FRAMES
              ? [...timeline.slice(1), frame]
              : [...timeline, frame];
        }
      }

      const generationChanged =
        resetGeneration !== undefined &&
        s.resetGeneration !== null &&
        resetGeneration !== s.resetGeneration;
      const clearFaults = resetFaults || generationChanged || seqRegressed;
      const nextReplayIndex = shouldResetHistory
        ? s.isPaused
          ? Math.max(0, timeline.length - 1)
          : null
        : s.replayIndex;

      return {
        nodes,
        links,
        history: baseHistory,
        timeline,
        replayIndex: nextReplayIndex,
        lastSeq: delta.seq,
        blastFaultIds: clearFaults ? [] : s.blastFaultIds,
        resetGeneration: resetGeneration ?? s.resetGeneration
      };
    }),
  clearFocusRequest: () => set({ focusNodeRequest: null }),
  requestFocusNode: (id) =>
    set({ selectedNodeId: id, focusNodeRequest: { id, nonce: Date.now() } }),

  reset: () =>
    set({
      nodes: {},
      links: {},
      selectedNodeId: null,
      routeTargetId: null,
      lastSeq: -1,
      history: {},
      timeline: [],
      isPaused: false,
      replayIndex: null,
      statusFilter: "all",
      kindFilter: "all",
      blastFaultIds: [],
      wsRttMs: null,
      edgeRenderMode: "canvas",
      commandPaletteOpen: false,
      focusNodeRequest: null,
      resetGeneration: null
    })
}));

export const selectNodeById = (id: string) => (s: GraphState) => s.nodes[id];
export const selectLinkById = (id: string) => (s: GraphState) => s.links[id];
