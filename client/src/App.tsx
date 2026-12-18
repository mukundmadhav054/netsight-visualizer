import { useEffect, useState } from "react";
import { ReactFlowProvider } from "reactflow";
import TopologyCanvas from "./components/TopologyCanvas";
import NodeInspector from "./components/NodeInspector";
import TelemetryGraph from "./components/TelemetryGraph";
import BlastRadiusPanel from "./components/BlastRadiusPanel";
import TimeTravelBar from "./components/TimeTravelBar";
import CommandPalette from "./components/CommandPalette";
import { Badge, Button } from "./components/DesignSystem";
import { useTopologyStream } from "./hooks/useTopologyStream";
import { useGraphStore } from "./store/graphStore";
import { resolveWsUrl } from "./utils/wsUrl";

const WS_URL = resolveWsUrl(
  (import.meta as unknown as { env: Record<string, string | undefined> }).env
    ?.VITE_TOPOLOGY_WS
);

export default function App() {
  const { status, buffered, sendCommand } = useTopologyStream(WS_URL);
  const [dark, setDark] = useState(true);
  const selectedNodeId = useGraphStore((s) => s.selectedNodeId);
  const wsRttMs = useGraphStore((s) => s.wsRttMs);
  const setCommandPaletteOpen = useGraphStore((s) => s.setCommandPaletteOpen);
  const nodeCount = useGraphStore((s) => Object.keys(s.nodes).length);
  const linkCount = useGraphStore((s) => Object.keys(s.links).length);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  return (
    <ReactFlowProvider>
      <div className="flex min-h-screen flex-col bg-slate-100 text-slate-900 dark:bg-[#020617] dark:text-slate-100">
        <a
          href="#canvas"
          className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-sky-600 focus:px-4 focus:py-2"
        >
          Skip to topology canvas
        </a>
        <header
          className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-900/80"
          role="banner"
        >
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-base font-bold tracking-tight">NetSight Visualizer</h1>
            <Badge tone="violet">Clos v2.5</Badge>
            <p
              className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300"
              aria-live="polite"
            >
              {status} · {nodeCount} nodes · {linkCount} links
              {buffered > 0 ? ` · ${buffered} buffered` : ""}
            </p>
            {wsRttMs !== null && (
              <Badge tone="info">{wsRttMs}ms RTT</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              ariaLabel="Open command palette"
              onClick={() => setCommandPaletteOpen(true)}
            >
              Cmd+K Search
            </Button>
            <Button
              variant="secondary"
              ariaLabel="Toggle color theme"
              onClick={() => setDark((d) => !d)}
            >
              {dark ? "Light" : "Dark"} mode
            </Button>
          </div>
        </header>

        <main className="relative grid flex-1 gap-3 p-3 lg:grid-cols-[240px_1fr_320px]">
          <aside aria-label="Filters and Blast Radius" className="z-10">
            <BlastRadiusPanel
              onRemoteFault={(targetId) => status === "open" && sendCommand({ type: "sim:fault", targetId })}
              onRemoteReset={() => status === "open" && sendCommand({ type: "sim:reset" })}
            />
          </aside>

          <section id="canvas" aria-label="Topology Canvas" className="relative flex flex-col gap-3">
            <div className="flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800/90 dark:bg-slate-950/80">
              <TopologyCanvas dark={dark} />
            </div>
            <TimeTravelBar />
          </section>

          <aside aria-label="Node Inspector and Telemetry" className="z-10 flex flex-col gap-3">
            <NodeInspector
              nodeId={selectedNodeId}
              onRemoteFault={(targetId) => status === "open" && sendCommand({ type: "sim:fault", targetId })}
              onRemoteRecover={(targetId) => status === "open" && sendCommand({ type: "sim:recover", targetId })}
            />
            <TelemetryGraph nodeId={selectedNodeId} />
          </aside>
        </main>

        <CommandPalette />
      </div>
    </ReactFlowProvider>
  );
}
