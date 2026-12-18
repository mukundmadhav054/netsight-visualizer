import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { broadcastDelta, createCursor, diffDelta, startHeartbeat, type LastSent } from "./ws/broadcast";
import { generateTopology, mulberry32, tickTopology } from "./sim/generator";

const PORT = Number(process.env.PORT ?? 4001);

let topo = generateTopology(520, 42);
const rand = mulberry32(1337);
let seq = 0;
let resetGeneration = 0;

const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok", seq, nodes: topo.nodes.length, links: topo.links.length }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server: httpServer });
const clientCursors = new Map<WebSocket, LastSent>();

wss.on("connection", (ws: WebSocket) => {
  const cursor = createCursor();
  clientCursors.set(ws, cursor);
  const snapshot = diffDelta(seq, topo.nodes, topo.links, cursor);
  ws.send(JSON.stringify({ type: "snapshot", resetGeneration, delta: snapshot }));

  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(String(raw)) as { type?: string; clientTs?: number; targetId?: string };
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", ts: Date.now(), clientTs: msg.clientTs }));
      } else if (msg.type === "sim:fault" && typeof msg.targetId === "string") {
        const node = topo.nodes.find((n) => n.id === msg.targetId);
        if (node) {
          node.status = "down";
          node.updatedAt = Date.now();
          const touchedLinks = topo.links.filter((l) => l.source === node.id || l.target === node.id);
          for (const l of touchedLinks) l.status = "down";
          seq += 1;
          broadcastDelta(wss, seq, [node], touchedLinks, clientCursors);
        }
      } else if (msg.type === "sim:recover" && typeof msg.targetId === "string") {
        const node = topo.nodes.find((n) => n.id === msg.targetId);
        if (node) {
          node.status = "healthy";
          node.updatedAt = Date.now();
          const touchedLinks = topo.links.filter((l) => l.source === node.id || l.target === node.id);
          for (const l of touchedLinks) {
            const otherId = l.source === node.id ? l.target : l.source;
            const other = topo.nodes.find((n) => n.id === otherId);
            if (!other || other.status !== "down") l.status = "up";
          }
          seq += 1;
          broadcastDelta(wss, seq, [node], touchedLinks, clientCursors);
        }
      } else if (msg.type === "sim:reset") {
        topo = generateTopology(520, 42);
        seq += 1;
        resetGeneration += 1;
        for (const [client, cur] of clientCursors.entries()) {
          if (client.readyState === client.OPEN) {
            cur.nodes.clear();
            cur.links.clear();
            const full = diffDelta(seq, topo.nodes, topo.links, cur);
            client.send(JSON.stringify({ type: "snapshot", resetFaults: true, resetGeneration, delta: full }));
          }
        }
      } else if (msg.type === "resync") {
        cursor.nodes.clear();
        cursor.links.clear();
        const full = diffDelta(seq, topo.nodes, topo.links, cursor);
        ws.send(JSON.stringify({ type: "snapshot", resetGeneration, delta: full }));
      }
    } catch {
      // Ignore malformed client frames.
    }
  });

  ws.on("close", () => {
    clientCursors.delete(ws);
  });
});

startHeartbeat(wss);

setInterval(() => {
  seq += 1;
  const changed = tickTopology(topo, rand);
  broadcastDelta(wss, seq, changed.nodes, changed.links, clientCursors);
}, 1000);

// eslint-disable-next-line no-console
console.log(`netsight-server listening on port ${PORT}`);
httpServer.listen(PORT);
