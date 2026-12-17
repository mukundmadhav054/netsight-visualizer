import { beforeEach, describe, expect, it } from "vitest";
import { useGraphStore, type TopoLink, type TopoNode } from "./store/graphStore";
import { computeBlastRadius, kShortestPaths } from "./utils/pathfinding";

function mkNode(id: string, kind: TopoNode["kind"], status: TopoNode["status"] = "healthy"): TopoNode {
  return { id, label: id, kind, x: 0, y: 0, status, load: 0.4, latencyMs: 12, updatedAt: 100 };
}

function mkLink(id: string, source: string, target: string, weight: number): TopoLink {
  return { id, source, target, weight, status: "up", utilization: 0.3 };
}

describe("Clos ECMP failover & Blast Radius", () => {
  const nodes = {
    "core-0": mkNode("core-0", "router"),
    "core-1": mkNode("core-1", "router"),
    "sw-000": mkNode("sw-000", "switch"),
    "host-000": mkNode("host-000", "host")
  };
  const links = {
    lcore: mkLink("lcore", "core-0", "core-1", 10),
    lpri: mkLink("lpri", "core-0", "sw-000", 5),
    lbak: mkLink("lbak", "core-1", "sw-000", 8),
    lh: mkLink("lh", "sw-000", "host-000", 1)
  };

  it("discovers both primary and ECMP failover backup paths", () => {
    const routes = kShortestPaths(nodes, links, "core-0", "sw-000", 2);
    expect(routes).toHaveLength(2);
    expect(routes[0]?.path).toEqual(["core-0", "sw-000"]);
    expect(routes[0]?.cost).toBe(5);
    expect(routes[1]?.path).toEqual(["core-0", "core-1", "sw-000"]);
    expect(routes[1]?.cost).toBe(18);
  });

  it("keeps dual-homed switches reachable with 0 orphaned nodes on single spine cut", () => {
    const report = computeBlastRadius(nodes, links, ["core-0"]);
    expect(report.orphanedNodeIds).toEqual([]);
    expect(report.ecmpProtectedCount).toBe(1);
    expect(report.impactedLinkIds).toContain("lpri");
  });

  it("reports orphaned nodes when all spine paths are cut", () => {
    const report = computeBlastRadius(nodes, links, ["core-0", "core-1"]);
    expect(report.orphanedNodeIds).toContain("sw-000");
    expect(report.orphanedNodeIds).toContain("host-000");
  });
});

describe("Ring-buffer telemetry & DVR Time-Travel", () => {
  beforeEach(() => {
    useGraphStore.getState().reset();
  });

  it("records per-node telemetry history and DVR frames bounded to 60", () => {
    const s = useGraphStore.getState();
    for (let seq = 1; seq <= 65; seq++) {
      s.applyDelta({
        seq,
        nodesUpsert: [
          {
            id: "core-0",
            label: "core-0",
            kind: "router",
            x: 10,
            y: 20,
            status: seq === 30 ? "degraded" : "healthy",
            load: (seq % 10) / 10,
            latencyMs: 10 + (seq % 10),
            updatedAt: seq * 1000
          }
        ]
      });
    }
    const st = useGraphStore.getState();
    expect(st.history["core-0"]).toHaveLength(60);
    expect(st.timeline).toHaveLength(60);
    expect(st.timeline.some((f) => f.hasIncident)).toBe(true);

    st.setPaused(true);
    expect(useGraphStore.getState().isPaused).toBe(true);
    expect(useGraphStore.getState().replayIndex).toBe(59);
    st.setReplayIndex(12);
    expect(useGraphStore.getState().replayIndex).toBe(12);
  });
});
