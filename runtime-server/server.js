/**
 * Runtime Dependency Tracking Server
 * ─────────────────────────────────────────────────────────────────────────
 * Receives instrumentation events from the browser-side tracker,
 * builds a live runtime dependency graph, and broadcasts updates
 * to all connected visualizer clients via WebSocket.
 *
 * Port: 7723 (WebSocket + HTTP REST)
 *
 * WebSocket message types (server → client):
 *   { type: 'snapshot', snapshot }   — full graph state on connect
 *   { type: 'batch',   events, snapshot } — incremental update
 *   { type: 'reset' }               — graph cleared
 *   { type: 'pong' }                — response to ping
 *
 * WebSocket message types (client → server):
 *   { type: 'batch',  events }      — tracked events from the app
 *   { type: 'event',  event }       — single tracked event
 *   { type: 'reset' }               — clear the graph
 *   { type: 'ping' }                — keep-alive
 */

import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.RT_PORT ? parseInt(process.env.RT_PORT) : 7723;
const GRAPH_OUTPUT = path.join(__dirname, '..', 'public', 'runtime-graph.json');
const MAX_LOG = 1000;

// ── In-memory graph state ──────────────────────────────────────────────
/** @type {Map<string, {id: string, type: string, label: string, callCount: number, firstSeen: number, lastSeen: number, active: boolean, metadata: Record<string, any>}>} */
const nodes = new Map();

/** @type {Map<string, {from: string, to: string, type: string, count: number, firstSeen: number, lastSeen: number}>} */
const edges = new Map();

/** @type {Array<{from: string, to: string, type: string, timestamp: number, metadata: Record<string, any>}>} */
const callLog = [];

let totalEvents = 0;
let sessionStart = Date.now();

// ── Graph manipulation ─────────────────────────────────────────────────
function ensureNode(id, type = 'file', extraMeta = {}) {
  if (!nodes.has(id)) {
    const label = id.includes('/')
      ? id.split('/').pop()
      : id;
    nodes.set(id, {
      id,
      type,
      label,
      callCount: 0,
      firstSeen: Date.now(),
      lastSeen: Date.now(),
      active: false,
      metadata: extraMeta,
    });
  }
  const node = nodes.get(id);
  // Merge any new metadata
  if (Object.keys(extraMeta).length > 0) {
    node.metadata = { ...node.metadata, ...extraMeta };
  }
  return node;
}

function recordEvent(event) {
  const { from, to, type = 'call', timestamp = Date.now(), metadata = {} } = event;
  if (!from || !to) return null;

  totalEvents++;

  // Infer node types from event metadata or event type
  const fromType = metadata.fromType || (type === 'route-change' ? 'route' : 'file');
  const toType   = metadata.toType   || (type === 'route-change' ? 'route' : 'file');

  // Update nodes
  const fromNode = ensureNode(from, fromType);
  fromNode.callCount++;
  fromNode.lastSeen = timestamp;
  fromNode.active   = true;

  const toNode = ensureNode(to, toType);
  toNode.lastSeen = timestamp;
  toNode.active   = true;

  // Update edge
  const edgeKey = `${from}→${to}:${type}`;
  if (!edges.has(edgeKey)) {
    edges.set(edgeKey, { from, to, type, count: 0, firstSeen: timestamp, lastSeen: timestamp });
  }
  const edge = edges.get(edgeKey);
  edge.count++;
  edge.lastSeen = timestamp;

  // Log entry
  const logEntry = { from, to, type, timestamp, metadata };
  callLog.push(logEntry);
  if (callLog.length > MAX_LOG) callLog.shift();

  // Deactivate nodes after 2.5s
  setTimeout(() => {
    if (nodes.has(from)) nodes.get(from).active = false;
    if (nodes.has(to))   nodes.get(to).active   = false;
  }, 2500);

  return logEntry;
}

function buildGraphSnapshot() {
  return {
    nodes: [...nodes.values()],
    edges: [...edges.values()],
    meta: {
      totalEvents,
      totalNodes: nodes.size,
      totalEdges: edges.size,
      sessionDuration: Math.round((Date.now() - sessionStart) / 1000),
      generatedAt: new Date().toISOString(),
    },
    recentLog: callLog.slice(-100),
  };
}

function persistGraph() {
  try {
    const dir = path.dirname(GRAPH_OUTPUT);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(GRAPH_OUTPUT, JSON.stringify(buildGraphSnapshot(), null, 2));
  } catch { /* ignore */ }
}

// ── HTTP Server ────────────────────────────────────────────────────────
const httpServer = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  // GET /graph
  if (req.method === 'GET' && url.pathname === '/graph') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(buildGraphSnapshot()));
    return;
  }

  // GET /log
  if (req.method === 'GET' && url.pathname === '/log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(callLog.slice(-200)));
    return;
  }

  // GET /health
  if (req.method === 'GET' && url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', port: PORT, totalEvents, nodes: nodes.size, edges: edges.size, uptime: process.uptime() }));
    return;
  }

  // POST /reset
  if (req.method === 'POST' && url.pathname === '/reset') {
    nodes.clear(); edges.clear(); callLog.length = 0; totalEvents = 0; sessionStart = Date.now();
    broadcast({ type: 'reset' });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  // POST /event
  if (req.method === 'POST' && url.pathname === '/event') {
    readBody(req, res, (body) => {
      const event = JSON.parse(body);
      const entry = recordEvent(event);
      if (entry) { broadcast({ type: 'event', event: entry, snapshot: buildGraphSnapshot() }); persistGraph(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  // POST /events
  if (req.method === 'POST' && url.pathname === '/events') {
    readBody(req, res, (body) => {
      const events = JSON.parse(body);
      const entries = (Array.isArray(events) ? events : []).map(recordEvent).filter(Boolean);
      if (entries.length > 0) { broadcast({ type: 'batch', events: entries, snapshot: buildGraphSnapshot() }); persistGraph(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, processed: entries.length }));
    });
    return;
  }

  res.writeHead(404); res.end('Not found');
});

function readBody(req, res, cb) {
  let body = '';
  req.on('data', c => { body += c; });
  req.on('end', () => {
    try { cb(body); } catch { res.writeHead(400); res.end('Bad JSON'); }
  });
}

// ── WebSocket Server ───────────────────────────────────────────────────
const wss = new WebSocketServer({ server: httpServer });
const clients = new Set();

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const c of clients) {
    if (c.readyState === 1 /* OPEN */) {
      try { c.send(data); } catch {}
    }
  }
}

wss.on('connection', (ws, req) => {
  const origin = req.headers.origin || req.socket.remoteAddress || 'unknown';
  console.log(`[RT] ✅ Client connected: ${origin} (total: ${clients.size + 1})`);
  clients.add(ws);

  // Send current snapshot on connect
  ws.send(JSON.stringify({ type: 'snapshot', snapshot: buildGraphSnapshot() }));

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }

    if (msg.type === 'batch') {
      const entries = (msg.events || []).map(recordEvent).filter(Boolean);
      if (entries.length > 0) {
        const snapshot = buildGraphSnapshot();
        broadcast({ type: 'batch', events: entries, snapshot });
        persistGraph();
      }
    } else if (msg.type === 'event') {
      const entry = recordEvent(msg.event);
      if (entry) { broadcast({ type: 'event', event: entry, snapshot: buildGraphSnapshot() }); persistGraph(); }
    } else if (msg.type === 'reset') {
      nodes.clear(); edges.clear(); callLog.length = 0; totalEvents = 0; sessionStart = Date.now();
      broadcast({ type: 'reset' });
    } else if (msg.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong' }));
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    console.log(`[RT] 👋 Client disconnected (total: ${clients.size})`);
  });

  ws.on('error', (err) => {
    console.error('[RT] WS error:', err.message);
    clients.delete(ws);
  });
});

// ── Start ──────────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`\n🔴 Runtime Tracker Server`);
  console.log(`   WebSocket : ws://localhost:${PORT}`);
  console.log(`   REST API  : http://localhost:${PORT}/graph`);
  console.log(`   Health    : http://localhost:${PORT}/health`);
  console.log(`   Reset     : POST http://localhost:${PORT}/reset\n`);
});

// Persist periodically every 10s
setInterval(persistGraph, 10_000);

process.on('SIGINT', () => {
  persistGraph();
  console.log('\n[RT] Graph saved. Goodbye.');
  process.exit(0);
});
