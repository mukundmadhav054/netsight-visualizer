export interface SimNode {
  id: string;
  label: string;
  kind: "switch" | "router" | "host";
  x: number;
  y: number;
  status: "healthy" | "degraded" | "down";
  load: number;
  latencyMs: number;
  tier: number;
  updatedAt: number;
}

export interface SimLink {
  id: string;
  source: string;
  target: string;
  weight: number;
  status: "up" | "down";
  utilization: number;
  latencyMs: number;
  capacityGbps: number;
}

/** Deterministic seeded PRNG (mulberry32) so sims are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Topology {
  nodes: SimNode[];
  links: SimLink[];
}

/**
 * Generate a 520-node dual-homed Spine-Leaf Clos topology:
 * - Tier 0: 8 Core/Spine routers in a bi-connected ring + chord mesh
 * - Tier 1: ~128 Distribution/Leaf switches, each dual-homed to 2 distinct Spines
 * - Tier 2: ~384 Hosts arranged cleanly in clusters under their leaf switch
 *
 * Adversarial resilience: single spine or uplink cuts trigger ECMP failover
 * rather than partitioning distribution switches.
 */
export function generateTopology(nodeCount = 520, seed = 42): Topology {
  const rand = mulberry32(seed);
  const nodes: SimNode[] = [];
  const links: SimLink[] = [];

  const coreCount = 8;
  const distCount = Math.floor((nodeCount - coreCount) * 0.25);
  const hostCount = nodeCount - coreCount - distCount;

  const spineSpan = 1600;
  const spineStartX = 240;
  const spineY = 140;

  for (let i = 0; i < coreCount; i++) {
    const x = spineStartX + (i / Math.max(1, coreCount - 1)) * spineSpan;
    const y = spineY + (i % 2 === 0 ? 0 : 36);
    nodes.push({
      id: `core-${i}`,
      label: `core-${i}`,
      kind: "router",
      x: Math.round(x),
      y: Math.round(y),
      status: "healthy",
      load: Number((0.2 + rand() * 0.4).toFixed(3)),
      latencyMs: Number((4 + rand() * 6).toFixed(1)),
      tier: 0,
      updatedAt: Date.now()
    });
  }

  // Spine ring + cross-chords for full spine resiliency.
  for (let i = 0; i < coreCount; i++) {
    const a = `core-${i}`;
    const b = `core-${(i + 1) % coreCount}`;
    links.push({
      id: `link-${a}-${b}`,
      source: a,
      target: b,
      weight: 10,
      status: "up",
      utilization: Number((0.15 + rand() * 0.45).toFixed(3)),
      latencyMs: 2.5,
      capacityGbps: 100
    });
    if (i < coreCount / 2) {
      const opp = `core-${i + coreCount / 2}`;
      links.push({
        id: `link-${a}-${opp}`,
        source: a,
        target: opp,
        weight: 14,
        status: "up",
        utilization: Number((0.1 + rand() * 0.35).toFixed(3)),
        latencyMs: 4.0,
        capacityGbps: 100
      });
    }
  }

  // Tier 1: Dual-homed switches arranged in clean staggered rows.
  const swCols = 16;
  const swCellW = 118;
  const swStartX = 140;
  const swStartY = 380;

  for (let i = 0; i < distCount; i++) {
    const id = `sw-${String(i).padStart(3, "0")}`;
    const primaryCore = `core-${i % coreCount}`;
    const backupCore = `core-${(i + 1) % coreCount}`;
    const col = i % swCols;
    const row = Math.floor(i / swCols);
    const x = swStartX + col * swCellW + (row % 2) * 32;
    const y = swStartY + row * 95;

    nodes.push({
      id,
      label: id,
      kind: "switch",
      x: Math.round(x),
      y: Math.round(y),
      status: rand() < 0.03 ? "degraded" : "healthy",
      load: Number((0.15 + rand() * 0.65).toFixed(3)),
      latencyMs: Number((8 + rand() * 14).toFixed(1)),
      tier: 1,
      updatedAt: Date.now()
    });

    // Primary uplink (OSPF cost 5)
    links.push({
      id: `link-${primaryCore}-${id}`,
      source: primaryCore,
      target: id,
      weight: 5,
      status: "up",
      utilization: Number((0.2 + rand() * 0.6).toFixed(3)),
      latencyMs: 3.2,
      capacityGbps: 40
    });

    // Redundant ECMP/failover uplink (OSPF cost 8)
    links.push({
      id: `link-${backupCore}-${id}`,
      source: backupCore,
      target: id,
      weight: 8,
      status: "up",
      utilization: Number((0.1 + rand() * 0.3).toFixed(3)),
      latencyMs: 4.5,
      capacityGbps: 40
    });
  }

  // Tier 2: Hosts grouped under their distribution switches.
  const hostCols = 32;
  const hostStartX = 110;
  const hostStartY = 1220;

  for (let i = 0; i < hostCount; i++) {
    const id = `host-${String(i).padStart(3, "0")}`;
    const sw = `sw-${String(i % distCount).padStart(3, "0")}`;
    const col = i % hostCols;
    const row = Math.floor(i / hostCols);
    const x = hostStartX + col * 58;
    const y = hostStartY + row * 56;

    nodes.push({
      id,
      label: id,
      kind: "host",
      x: Math.round(x),
      y: Math.round(y),
      status: "healthy",
      load: Number((0.05 + rand() * 0.4).toFixed(3)),
      latencyMs: Number((12 + rand() * 18).toFixed(1)),
      tier: 2,
      updatedAt: Date.now()
    });

    links.push({
      id: `link-${sw}-${id}`,
      source: sw,
      target: id,
      weight: 1,
      status: "up",
      utilization: Number((0.05 + rand() * 0.35).toFixed(3)),
      latencyMs: 1.5,
      capacityGbps: 10
    });
  }

  return { nodes, links };
}

/** Mutate a small random subset to produce the next heartbeat delta. */
export function tickTopology(topo: Topology, rand: () => number): { nodes: SimNode[]; links: SimLink[] } {
  const changedNodes: SimNode[] = [];
  const changedLinks: SimLink[] = [];
  const n = Math.min(12, topo.nodes.length);
  for (let i = 0; i < n; i++) {
    const node = topo.nodes[Math.floor(rand() * topo.nodes.length)];
    node.load = Number(Math.max(0.02, Math.min(0.99, node.load + (rand() - 0.5) * 0.18)).toFixed(3));
    node.latencyMs = Number(Math.max(1, Math.min(250, 6 + node.load * 42 + rand() * 8)).toFixed(1));
    node.updatedAt = Date.now();
    if (node.status !== "down" && rand() < 0.025) {
      node.status = node.load > 0.8 ? "degraded" : node.status === "healthy" ? "degraded" : "healthy";
    }
    changedNodes.push({ ...node });
  }
  const m = Math.min(12, topo.links.length);
  for (let i = 0; i < m; i++) {
    const link = topo.links[Math.floor(rand() * topo.links.length)];
    if (link.status === "up") {
      link.utilization = Number(Math.max(0.02, Math.min(0.98, link.utilization + (rand() - 0.5) * 0.15)).toFixed(3));
      link.latencyMs = Number((1.5 + link.utilization * 18).toFixed(1));
    }
    changedLinks.push({ ...link });
  }
  return { nodes: changedNodes, links: changedLinks };
}
