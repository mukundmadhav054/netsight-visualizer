import type { TopoLink, TopoNode, NodeStatus } from "../store/graphStore";

export interface AdjEntry {
  to: string;
  weight: number;
  linkId: string;
}

export function buildAdjacency(
  nodes: Record<string, TopoNode>,
  links: Record<string, TopoLink>,
  opts: { failedNodes?: Set<string>; failedLinks?: Set<string> } = {}
): Map<string, AdjEntry[]> {
  const adj = new Map<string, AdjEntry[]>();
  for (const id of Object.keys(nodes)) adj.set(id, []);
  for (const link of Object.values(links)) {
    if (link.status === "down") continue;
    if (opts.failedLinks?.has(link.id)) continue;
    const a = nodes[link.source];
    const b = nodes[link.target];
    if (!a || !b) continue;
    if (a.status === "down" || b.status === "down") continue;
    if (opts.failedNodes?.has(a.id) || opts.failedNodes?.has(b.id)) continue;
    adj.get(a.id)?.push({ to: b.id, weight: link.weight, linkId: link.id });
    adj.get(b.id)?.push({ to: a.id, weight: link.weight, linkId: link.id });
  }
  return adj;
}

/** Unweighted BFS shortest-hop path (OSPF equal-cost baseline). */
export function bfsPath(
  nodes: Record<string, TopoNode>,
  links: Record<string, TopoLink>,
  from: string,
  to: string,
  failedNodes: Set<string> = new Set()
): string[] {
  if (!nodes[from] || !nodes[to]) return [];
  if (from === to) return [from];
  const adj = buildAdjacency(nodes, links, { failedNodes });
  const prev = new Map<string, string | null>([[from, null]]);
  const queue: string[] = [from];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++] as string;
    if (cur === to) break;
    for (const e of adj.get(cur) ?? []) {
      if (!prev.has(e.to)) {
        prev.set(e.to, cur);
        queue.push(e.to);
      }
    }
  }
  if (!prev.has(to)) return [];
  const path: string[] = [];
  let cur: string | null | undefined = to;
  while (cur !== null && cur !== undefined) {
    path.unshift(cur);
    cur = prev.get(cur) ?? null;
  }
  return path;
}

export interface DijkstraResult {
  path: string[];
  linkIds: string[];
  cost: number;
}

class MinHeap {
  private items: { id: string; dist: number }[] = [];
  get size(): number {
    return this.items.length;
  }
  push(id: string, dist: number): void {
    this.items.push({ id, dist });
    let i = this.items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.items[p]!.dist <= this.items[i]!.dist) break;
      [this.items[p], this.items[i]] = [this.items[i]!, this.items[p]!];
      i = p;
    }
  }
  pop(): { id: string; dist: number } | undefined {
    const top = this.items[0];
    const last = this.items.pop();
    if (this.items.length > 0 && last) {
      this.items[0] = last;
      let i = 0;
      const n = this.items.length;
      for (;;) {
        let smallest = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && this.items[l]!.dist < this.items[smallest]!.dist) smallest = l;
        if (r < n && this.items[r]!.dist < this.items[smallest]!.dist) smallest = r;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [this.items[smallest]!, this.items[i]!];
        i = smallest;
      }
    }
    return top;
  }
}

/** Binary-heap O((V+E) log V) weighted Dijkstra (OSPF cost-aware). */
export function dijkstraPath(
  nodes: Record<string, TopoNode>,
  links: Record<string, TopoLink>,
  from: string,
  to: string,
  failedNodes: Set<string> = new Set(),
  failedLinks: Set<string> = new Set()
): DijkstraResult {
  if (!nodes[from] || !nodes[to]) return { path: [], linkIds: [], cost: Infinity };
  if (failedNodes.has(from) || failedNodes.has(to)) return { path: [], linkIds: [], cost: Infinity };
  if (nodes[from]?.status === "down" || nodes[to]?.status === "down") {
    return { path: [], linkIds: [], cost: Infinity };
  }
  if (from === to) return { path: [from], linkIds: [], cost: 0 };

  const adj = buildAdjacency(nodes, links, { failedNodes, failedLinks });
  const dist = new Map<string, number>([[from, 0]]);
  const prev = new Map<string, { node: string | null; linkId: string | null }>([
    [from, { node: null, linkId: null }]
  ]);
  const heap = new MinHeap();
  heap.push(from, 0);

  while (heap.size > 0) {
    const top = heap.pop();
    if (!top) break;
    if (top.dist > (dist.get(top.id) ?? Infinity)) continue;
    if (top.id === to) break;
    for (const e of adj.get(top.id) ?? []) {
      const nd = top.dist + e.weight;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, { node: top.id, linkId: e.linkId });
        heap.push(e.to, nd);
      }
    }
  }

  if (!prev.has(to)) return { path: [], linkIds: [], cost: Infinity };
  const path: string[] = [];
  const linkIds: string[] = [];
  let cur: string | null = to;
  while (cur !== null) {
    path.unshift(cur);
    const p = prev.get(cur);
    if (p?.linkId) linkIds.unshift(p.linkId);
    cur = p?.node ?? null;
  }
  return { path, linkIds, cost: dist.get(to) ?? Infinity };
}

/**
 * Compute up to `k` diverse OSPF paths (primary + ECMP/failover backups)
 * by probing edge-disjoint alternatives around primary transit links.
 */
export function kShortestPaths(
  nodes: Record<string, TopoNode>,
  links: Record<string, TopoLink>,
  from: string,
  to: string,
  k = 2,
  failedNodes: Set<string> = new Set(),
  failedLinks: Set<string> = new Set()
): DijkstraResult[] {
  const results: DijkstraResult[] = [];
  const seenSignatures = new Set<string>();
  const primary = dijkstraPath(nodes, links, from, to, failedNodes, failedLinks);
  if (primary.path.length === 0) return results;
  results.push(primary);
  seenSignatures.add(primary.path.join("->"));

  for (const linkId of primary.linkIds) {
    const altFailedLinks = new Set(failedLinks);
    altFailedLinks.add(linkId);
    const alt = dijkstraPath(nodes, links, from, to, failedNodes, altFailedLinks);
    if (alt.path.length > 0) {
      const sig = alt.path.join("->");
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        results.push(alt);
      }
    }
  }
  return results.sort((a, b) => a.cost - b.cost).slice(0, k);
}

export interface BlastRadiusReport {
  failedNodeIds: string[];
  impactedLinkIds: string[];
  orphanedNodeIds: string[];
  reroutedCount: number;
  ecmpProtectedCount: number;
}

/**
 * Compute topological blast radius when `failIds` go down.
 */
export function computeBlastRadius(
  nodes: Record<string, TopoNode>,
  links: Record<string, TopoLink>,
  failIds: string[]
): BlastRadiusReport {
  const failedSet = new Set(failIds);
  const impactedLinkIds: string[] = [];
  for (const l of Object.values(links)) {
    if (failedSet.has(l.source) || failedSet.has(l.target) || l.status === "down") {
      impactedLinkIds.push(l.id);
    }
  }

  const adj = buildAdjacency(nodes, links, { failedNodes: failedSet });
  const seeds = Object.values(nodes)
    .filter((n) => n.kind === "router" && n.status !== "down" && !failedSet.has(n.id))
    .map((n) => n.id);

  const hasRouters = Object.values(nodes).some((n) => n.kind === "router");
  if (seeds.length === 0 && !hasRouters) {
    const firstAlive = Object.values(nodes).find((n) => n.status !== "down" && !failedSet.has(n.id));
    if (firstAlive) seeds.push(firstAlive.id);
  }

  const reachable = new Set<string>(seeds);
  const queue = [...seeds];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++] as string;
    for (const e of adj.get(cur) ?? []) {
      if (!reachable.has(e.to)) {
        reachable.add(e.to);
        queue.push(e.to);
      }
    }
  }

  const orphanedNodeIds: string[] = [];
  let ecmpProtectedCount = 0;
  for (const n of Object.values(nodes)) {
    if (failedSet.has(n.id) || n.status === "down") continue;
    if (!reachable.has(n.id)) {
      orphanedNodeIds.push(n.id);
    } else if (n.kind === "switch") {
      const lostUplink = Object.values(links).some((l) => {
        if (l.source !== n.id && l.target !== n.id) return false;
        const peerId = l.source === n.id ? l.target : l.source;
        const peer = nodes[peerId];
        return peer?.kind === "router" && (failedSet.has(peerId) || peer.status === "down");
      });
      if (lostUplink) ecmpProtectedCount += 1;
    }
  }

  return {
    failedNodeIds: [...failedSet],
    impactedLinkIds,
    orphanedNodeIds,
    reroutedCount: ecmpProtectedCount,
    ecmpProtectedCount
  };
}

/**
 * Failure emulation: mark nodes down and recompute the route.
 */
export function emulateFailure(
  nodes: Record<string, TopoNode>,
  links: Record<string, TopoLink>,
  from: string,
  to: string,
  failIds: string[]
): { path: string[]; cost: number; failed: string[] } {
  const failed = new Set(failIds);
  const failedNodes: Record<string, TopoNode> = { ...nodes };
  for (const id of failed) {
    const n = failedNodes[id];
    if (n) failedNodes[id] = { ...n, status: "down" as NodeStatus };
  }
  const { path, cost } = dijkstraPath(failedNodes, links, from, to);
  return { path, cost, failed: [...failed] };
}
