import { useState, useEffect, useCallback, useRef } from 'react';
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  useNodesState,
  useEdgesState,
  MarkerType,
  BackgroundVariant,
  type Node,
  type Edge,
  useReactFlow,
  ReactFlowProvider,
  Panel,
} from '@xyflow/react';
import {
  Activity, Play, Square, Trash2, GitCommit, Zap,
  ArrowRight, Clock, Radio, BarChart2, RefreshCw, Download,
} from 'lucide-react';
import { getLayoutedElements } from './layout';

// ── Types ────────────────────────────────────────────────────────────────
interface RtNode {
  id: string;
  type: string;
  label: string;
  callCount: number;
  firstSeen: number;
  lastSeen: number;
  active: boolean;
}

interface RtEdge {
  from: string;
  to: string;
  type: string;
  count: number;
  firstSeen: number;
  lastSeen: number;
}

interface RtLogEntry {
  from: string;
  to: string;
  type: string;
  timestamp: number;
  metadata?: Record<string, any>;
}

interface RtMeta {
  totalEvents: number;
  totalNodes: number;
  totalEdges: number;
  sessionDuration: number;
  generatedAt: string;
}

interface GraphSnapshot {
  nodes: RtNode[];
  edges: RtEdge[];
  meta: RtMeta;
  recentLog: RtLogEntry[];
}

// ── Constants ────────────────────────────────────────────────────────────
const WS_PORT = 7723;

const EVENT_TYPE_COLORS: Record<string, string> = {
  'render':         '#3b82f6',
  'dynamic-import': '#8b5cf6',
  'route-change':   '#f59e0b',
  'call':           '#10b981',
  'uses':           '#0ea5e9',
};

const NODE_TYPE_COLORS: Record<string, { bg: string; border: string; glow: string }> = {
  file:           { bg: '#3b82f6', border: '#2563eb', glow: 'rgba(59,130,246,0.4)' },
  route:          { bg: '#f59e0b', border: '#d97706', glow: 'rgba(245,158,11,0.4)' },
  module:         { bg: '#8b5cf6', border: '#7c3aed', glow: 'rgba(139,92,246,0.4)' },
  'dynamic-import': { bg: '#8b5cf6', border: '#7c3aed', glow: 'rgba(139,92,246,0.4)' },
};

const DEFAULT_NODE_COLOR = { bg: '#6b7280', border: '#4b5563', glow: 'rgba(107,114,128,0.3)' };

function eventTypeColor(type: string) {
  return EVENT_TYPE_COLORS[type] || '#6b7280';
}

function nodeColor(type: string) {
  return NODE_TYPE_COLORS[type] || DEFAULT_NODE_COLOR;
}

// ── Custom node renderer ──────────────────────────────────────────────────
function RuntimeNode({ data }: { data: any }) {
  const c = nodeColor(data.nodeType);
  const isActive = data.isActive;
  const isSelected = data.isSelected;

  return (
    <div
      style={{
        background: isActive
          ? `radial-gradient(circle at 35% 35%, ${c.bg}ff, ${c.bg}cc)`
          : isSelected
          ? `radial-gradient(circle at 35% 35%, ${c.bg}dd, ${c.bg}99)`
          : `${c.bg}22`,
        border: `2px solid ${isActive || isSelected ? c.bg : c.border + '55'}`,
        borderRadius: '50%',
        width: 48,
        height: 48,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: isActive
          ? `0 0 0 4px ${c.glow}, 0 0 20px ${c.bg}60`
          : isSelected
          ? `0 0 0 3px ${c.glow}`
          : '0 2px 6px rgba(0,0,0,0.15)',
        transition: 'all 0.2s cubic-bezier(0.4,0,0.2,1)',
        cursor: 'pointer',
        position: 'relative',
      }}
      title={data.id}
    >
      {/* Hot indicator */}
      {isActive && (
        <div style={{
          position: 'absolute', top: -2, right: -2,
          width: 10, height: 10, borderRadius: '50%',
          background: '#10b981',
          border: '2px solid #fff',
          boxShadow: '0 0 6px #10b981',
          animation: 'pulseGreen 1s infinite',
        }} />
      )}

      {/* Node type icon label */}
      <span style={{
        fontSize: 10,
        fontWeight: 700,
        color: isActive || isSelected ? '#fff' : c.bg,
        fontFamily: "'JetBrains Mono', monospace",
        letterSpacing: '-0.02em',
        userSelect: 'none',
      }}>
        {data.nodeType === 'route' ? '⇌' : data.nodeType === 'module' ? '⬡' : '◈'}
      </span>

      {/* Label below */}
      <div style={{
        position: 'absolute',
        top: 52,
        left: '50%',
        transform: 'translateX(-50%)',
        width: 140,
        textAlign: 'center',
        fontSize: 11,
        fontWeight: isSelected ? 700 : 500,
        color: isSelected ? c.bg : '#374151',
        fontFamily: "'JetBrains Mono', monospace",
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        pointerEvents: 'none',
        letterSpacing: '-0.01em',
      }}>
        {data.label || data.id?.split('/').pop() || data.id}
      </div>

      {/* Call count badge */}
      {data.callCount > 1 && (
        <div style={{
          position: 'absolute',
          bottom: -4, left: '50%',
          transform: 'translateX(-50%)',
          background: c.bg,
          color: '#fff',
          fontSize: 9,
          fontWeight: 700,
          padding: '1px 5px',
          borderRadius: 99,
          border: '1.5px solid #fff',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
        }}>
          ×{data.callCount}
        </div>
      )}
    </div>
  );
}

const nodeTypes = { rtNode: RuntimeNode };

// ── Main RuntimeView component ────────────────────────────────────────────
function RuntimeViewInner() {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const [connected, setConnected] = useState(false);
  const [recording, setRecording] = useState(true);
  const [meta, setMeta] = useState<RtMeta | null>(null);
  const [log, setLog] = useState<RtLogEntry[]>([]);
  const [selectedEventType, setSelectedEventType] = useState<string | null>(null);
  const [autoLayout, setAutoLayout] = useState(true);
  const [rawNodes, setRawNodes] = useState<RtNode[]>([]);
  const [rawEdges, setRawEdges] = useState<RtEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [eventTypeCounts, setEventTypeCounts] = useState<Record<string, number>>({});

  const { fitView } = useReactFlow();
  const logRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const recordingRef = useRef(recording);
  recordingRef.current = recording;

  // ── WebSocket ────────────────────────────────────────────────────────
  useEffect(() => {
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connect = () => {
      const ws = new WebSocket(`ws://localhost:${WS_PORT}`);
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);

      ws.onclose = () => {
        setConnected(false);
        reconnectTimer = setTimeout(connect, 3000);
      };

      ws.onmessage = (msg) => {
        if (!recordingRef.current) return;
        try {
          const data = JSON.parse(msg.data);
          if (data.type === 'snapshot' || data.type === 'event' || data.type === 'batch') {
            const snap: GraphSnapshot = data.snapshot;
            if (snap) {
              setRawNodes(snap.nodes || []);
              setRawEdges(snap.edges || []);
              setMeta(snap.meta || null);
              if (snap.recentLog) {
                setLog(snap.recentLog);
                // Count event types
                const counts: Record<string, number> = {};
                snap.recentLog.forEach(e => { counts[e.type] = (counts[e.type] || 0) + 1; });
                setEventTypeCounts(counts);
              }
            }
          } else if (data.type === 'reset') {
            setRawNodes([]);
            setRawEdges([]);
            setLog([]);
            setMeta(null);
            setEventTypeCounts({});
          }
        } catch {}
      };
    };

    connect();
    return () => {
      wsRef.current?.close();
      clearTimeout(reconnectTimer);
    };
  }, []);

  // Auto-scroll log
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = 0;
    }
  }, [log]);

  // ── Build React Flow graph from raw data ─────────────────────────────
  useEffect(() => {
    if (rawNodes.length === 0) {
      setNodes([]);
      setEdges([]);
      return;
    }

    const now = Date.now();

    const flowNodes: Node[] = rawNodes.map((n) => ({
      id: n.id,
      type: 'rtNode',
      position: { x: 0, y: 0 },
      data: {
        id: n.id,
        nodeType: n.type,
        label: n.label || n.id.split('/').pop(),
        callCount: n.callCount,
        isActive: n.active && now - n.lastSeen < 3000,
        isSelected: n.id === selectedNodeId,
      },
    }));

    const flowEdges: Edge[] = rawEdges
      .filter(e => {
        if (selectedEventType && e.type !== selectedEventType) return false;
        return true;
      })
      .map((e, i) => {
        const isRecent = now - e.lastSeen < 2500;
        const color = eventTypeColor(e.type);
        return {
          id: `e-${i}-${e.from}-${e.to}`,
          source: e.from,
          target: e.to,
          animated: isRecent,
          label: e.type !== 'render' ? e.type : undefined,
          labelStyle: { fontSize: 9, fill: color, fontFamily: "'JetBrains Mono', monospace" },
          labelBgStyle: { fill: 'rgba(255,255,255,0.85)', borderRadius: 3 },
          style: {
            stroke: isRecent ? color : color + '55',
            strokeWidth: isRecent ? 2.5 : 1.5,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: isRecent ? color : color + '55',
            width: 12,
            height: 12,
          },
          data: { edgeType: e.type, count: e.count },
        };
      });

    if (autoLayout) {
      const { nodes: ln, edges: le } = getLayoutedElements(flowNodes, flowEdges, 'LR');
      setNodes(ln);
      setEdges(le);
      if (ln.length <= 6) {
        setTimeout(() => fitView({ padding: 0.25, duration: 400 }), 60);
      }
    } else {
      setNodes(prev => {
        const existing = new Map(prev.map(n => [n.id, n]));
        return flowNodes.map(n => ({ ...n, position: existing.get(n.id)?.position ?? n.position }));
      });
      setEdges(flowEdges);
    }
  }, [rawNodes, rawEdges, selectedEventType, autoLayout, selectedNodeId, setNodes, setEdges, fitView]);

  // ── Handlers ─────────────────────────────────────────────────────────
  const clearGraph = useCallback(async () => {
    try {
      await fetch(`http://localhost:${WS_PORT}/reset`, { method: 'POST' });
    } catch {}
  }, []);

  const exportGraph = useCallback(() => {
    const data = { nodes: rawNodes, edges: rawEdges, meta, log, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `runtime-graph-${Date.now()}.json`;
    a.click();
  }, [rawNodes, rawEdges, meta, log]);

  const onNodeClick = useCallback((_: any, node: Node) => {
    setSelectedNodeId(id => id === node.id ? null : node.id);
  }, []);

  const filteredLog = selectedEventType
    ? log.filter(e => e.type === selectedEventType)
    : log;

  const uniqueEventTypes = [...new Set(log.map(e => e.type))];

  // ── Empty state ───────────────────────────────────────────────────────
  const isEmpty = rawNodes.length === 0;

  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', fontFamily: 'Inter, sans-serif' }}>

      {/* ── Graph Canvas ── */}
      <div style={{ flex: 1, position: 'relative', background: '#fafbfc' }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={onNodeClick}
          onPaneClick={() => setSelectedNodeId(null)}
          nodeTypes={nodeTypes}
          fitView
          minZoom={0.05}
          maxZoom={3}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} size={1} color="#e5e7eb" variant={BackgroundVariant.Dots} />
          <Controls position="bottom-left" showInteractive={false} />
          <MiniMap
            nodeColor={n => nodeColor((n.data as any)?.nodeType || 'file').bg + '99'}
            maskColor="rgba(250,251,252,0.8)"
            style={{ background: 'rgba(255,255,255,0.95)', border: '1px solid rgba(0,0,0,0.09)', borderRadius: 10 }}
            position="bottom-right"
            pannable zoomable
          />

          {/* ── Top-left toolbar ── */}
          <Panel position="top-left">
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {/* Connection status */}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '5px 12px', borderRadius: 99,
                background: 'rgba(255,255,255,0.95)',
                border: `1px solid ${connected ? 'rgba(16,185,129,0.3)' : 'rgba(239,68,68,0.3)'}`,
                boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
                fontSize: 11.5, fontWeight: 600,
                color: connected ? '#059669' : '#dc2626',
              }}>
                <div style={{
                  width: 7, height: 7, borderRadius: '50%',
                  background: connected ? '#10b981' : '#ef4444',
                  boxShadow: connected ? '0 0 8px #10b981' : 'none',
                  animation: connected ? 'pulseGreen 2s infinite' : 'none',
                }} />
                <Radio size={11} />
                {connected ? 'Live' : 'Disconnected'}
              </div>

              {/* Record / Pause */}
              <button
                onClick={() => setRecording(r => !r)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '5px 12px', borderRadius: 99,
                  background: recording ? '#fee2e2' : 'rgba(255,255,255,0.95)',
                  border: `1px solid ${recording ? '#fca5a5' : 'rgba(0,0,0,0.12)'}`,
                  color: recording ? '#991b1b' : '#475569',
                  fontSize: 11.5, fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
                }}
              >
                {recording
                  ? <><Square size={11} fill="currentColor" /> Pause</>
                  : <><Play size={11} fill="currentColor" /> Resume</>
                }
              </button>

              {/* Clear */}
              <button
                onClick={clearGraph}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '5px 12px', borderRadius: 99,
                  background: 'rgba(255,255,255,0.95)',
                  border: '1px solid rgba(0,0,0,0.12)',
                  color: '#475569', fontSize: 11.5, fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
                }}
              >
                <Trash2 size={11} /> Clear
              </button>

              {/* Fit */}
              <button
                onClick={() => fitView({ padding: 0.2, duration: 400 })}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '5px 10px', borderRadius: 99,
                  background: 'rgba(255,255,255,0.95)',
                  border: '1px solid rgba(0,0,0,0.12)',
                  color: '#475569', fontSize: 11.5, fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
                }}
                title="Fit view"
              >
                <RefreshCw size={11} />
              </button>

              {/* Auto layout toggle */}
              <button
                onClick={() => setAutoLayout(v => !v)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5,
                  padding: '5px 12px', borderRadius: 99,
                  background: autoLayout ? 'rgba(59,130,246,0.08)' : 'rgba(255,255,255,0.95)',
                  border: `1px solid ${autoLayout ? 'rgba(59,130,246,0.3)' : 'rgba(0,0,0,0.12)'}`,
                  color: autoLayout ? '#2563eb' : '#475569',
                  fontSize: 11.5, fontWeight: 600,
                  cursor: 'pointer',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
                }}
                title="Auto-layout graph"
              >
                <BarChart2 size={11} /> Auto-Layout
              </button>

              {/* Export */}
              {rawNodes.length > 0 && (
                <button
                  onClick={exportGraph}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 5,
                    padding: '5px 12px', borderRadius: 99,
                    background: 'rgba(255,255,255,0.95)',
                    border: '1px solid rgba(0,0,0,0.12)',
                    color: '#475569', fontSize: 11.5, fontWeight: 600,
                    cursor: 'pointer',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
                  }}
                >
                  <Download size={11} /> Export JSON
                </button>
              )}
            </div>
          </Panel>

          {/* ── Stats panel top-right ── */}
          {meta && (
            <Panel position="top-right">
              <div style={{
                display: 'flex', gap: 6, alignItems: 'center',
              }}>
                {[
                  { val: meta.totalNodes, label: 'Nodes', color: '#3b82f6', Icon: Activity },
                  { val: meta.totalEdges, label: 'Edges', color: '#10b981', Icon: ArrowRight },
                  { val: meta.totalEvents, label: 'Events', color: '#8b5cf6', Icon: Zap },
                  { val: `${meta.sessionDuration}s`, label: 'Session', color: '#f59e0b', Icon: Clock },
                ].map(({ val, label, color, Icon }) => (
                  <div key={label} style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                    gap: 2, padding: '6px 12px',
                    background: 'rgba(255,255,255,0.95)',
                    border: `1px solid ${color}22`,
                    borderRadius: 10,
                    boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
                    minWidth: 56,
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Icon size={10} color={color} />
                      <span style={{ fontSize: 15, fontWeight: 800, color, lineHeight: 1 }}>{val}</span>
                    </div>
                    <span style={{ fontSize: 9, fontWeight: 600, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                      {label}
                    </span>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {/* ── Event type legend ── */}
          {uniqueEventTypes.length > 0 && (
            <Panel position="bottom-left" style={{ marginBottom: 48 }}>
              <div style={{
                background: 'rgba(255,255,255,0.95)',
                border: '1px solid rgba(0,0,0,0.09)',
                borderRadius: 10,
                padding: '10px 12px',
                boxShadow: '0 2px 8px rgba(0,0,0,0.07)',
              }}>
                <div style={{ fontSize: 9, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 7 }}>
                  Event Types
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {uniqueEventTypes.map(t => (
                    <button
                      key={t}
                      onClick={() => setSelectedEventType(v => v === t ? null : t)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 7,
                        background: selectedEventType === t ? `${eventTypeColor(t)}14` : 'transparent',
                        border: `1px solid ${selectedEventType === t ? eventTypeColor(t) + '40' : 'transparent'}`,
                        borderRadius: 6, padding: '3px 7px',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ width: 8, height: 8, borderRadius: '50%', background: eventTypeColor(t), flexShrink: 0 }} />
                      <span style={{ fontSize: 11, color: '#374151', fontWeight: 500 }}>{t}</span>
                      {eventTypeCounts[t] && (
                        <span style={{
                          marginLeft: 'auto', fontSize: 9, fontWeight: 700,
                          color: eventTypeColor(t),
                          background: `${eventTypeColor(t)}14`, borderRadius: 99,
                          padding: '1px 5px',
                        }}>
                          {eventTypeCounts[t]}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </Panel>
          )}
        </ReactFlow>

        {/* ── Empty state overlay ── */}
        {isEmpty && (
          <div style={{
            position: 'absolute', inset: 0, display: 'flex',
            flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 16, pointerEvents: 'none',
          }}>
            <div style={{
              width: 64, height: 64, borderRadius: 18,
              background: connected
                ? 'linear-gradient(135deg, #3b82f6, #0ea5e9)'
                : 'linear-gradient(135deg, #e5e7eb, #d1d5db)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: connected ? '0 4px 24px rgba(59,130,246,0.35)' : 'none',
              animation: connected ? 'pulse-ring 2.5s infinite' : 'none',
            }}>
              <Radio size={28} color={connected ? '#fff' : '#9ca3af'} />
            </div>
            <div style={{ textAlign: 'center' }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#1e293b' }}>
                {connected ? 'Waiting for runtime events…' : 'Server not connected'}
              </p>
              <p style={{ margin: '5px 0 0', fontSize: 12, color: '#94a3b8', maxWidth: 320 }}>
                {connected
                  ? 'Interact with your dev app (navigate, click, render components) to see the live graph populate.'
                  : 'Start the runtime server: npm run runtime'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* ── Call Log Sidebar ── */}
      <div style={{
        width: 300, background: '#ffffff',
        borderLeft: '1px solid rgba(0,0,0,0.07)',
        display: 'flex', flexDirection: 'column',
        fontFamily: 'Inter, sans-serif',
        flexShrink: 0,
      }}>
        {/* Header */}
        <div style={{
          padding: '12px 14px',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          background: '#f8fafc',
          flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 6 }}>
            <Activity size={13} color="#3b82f6" />
            <span style={{ fontSize: 12, fontWeight: 700, color: '#1e293b' }}>Execution Stream</span>
            {filteredLog.length > 0 && (
              <span style={{
                marginLeft: 'auto', fontSize: 9, fontWeight: 700, color: '#3b82f6',
                background: 'rgba(59,130,246,0.1)', borderRadius: 99, padding: '2px 7px',
              }}>
                {filteredLog.length}
              </span>
            )}
          </div>

          {/* Filter chips */}
          {uniqueEventTypes.length > 0 && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <button
                style={{
                  padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 600, cursor: 'pointer',
                  background: !selectedEventType ? '#1e293b' : 'transparent',
                  border: `1px solid ${!selectedEventType ? '#1e293b' : 'rgba(0,0,0,0.12)'}`,
                  color: !selectedEventType ? '#fff' : '#6b7280',
                }}
                onClick={() => setSelectedEventType(null)}
              >
                All
              </button>
              {uniqueEventTypes.map(t => (
                <button
                  key={t}
                  style={{
                    padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 600, cursor: 'pointer',
                    background: selectedEventType === t ? `${eventTypeColor(t)}20` : 'transparent',
                    border: `1px solid ${selectedEventType === t ? eventTypeColor(t) + '50' : 'rgba(0,0,0,0.1)'}`,
                    color: selectedEventType === t ? eventTypeColor(t) : '#6b7280',
                  }}
                  onClick={() => setSelectedEventType(v => v === t ? null : t)}
                >
                  {t}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Log entries */}
        <div ref={logRef} style={{ flex: 1, overflowY: 'auto', padding: '10px' }}>
          {filteredLog.length === 0 ? (
            <div style={{
              fontSize: 12, color: '#94a3b8', textAlign: 'center', marginTop: 48, lineHeight: 1.7,
            }}>
              <Activity size={28} color="#e2e8f0" style={{ display: 'block', margin: '0 auto 10px' }} />
              No events captured yet.<br />
              Interact with your dev app.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {[...filteredLog].reverse().map((ev, i) => {
                const color = eventTypeColor(ev.type);
                const fromLabel = ev.from?.split('/').pop() || ev.from;
                const toLabel   = ev.to?.split('/').pop()   || ev.to;
                return (
                  <div
                    key={i}
                    style={{
                      padding: '8px 10px',
                      background: '#f8fafc',
                      border: `1px solid rgba(0,0,0,0.06)`,
                      borderLeft: `3px solid ${color}`,
                      borderRadius: '0 7px 7px 0',
                      fontSize: 11,
                      fontFamily: "'JetBrains Mono', monospace",
                    }}
                  >
                    {/* Timestamp & type */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, alignItems: 'center' }}>
                      <span style={{
                        fontSize: 9, fontWeight: 700,
                        color: '#fff', background: color,
                        padding: '1px 6px', borderRadius: 99,
                        textTransform: 'uppercase', letterSpacing: '0.06em',
                      }}>
                        {ev.type}
                      </span>
                      <span style={{ fontSize: 9, color: '#94a3b8' }}>
                        {new Date(ev.timestamp).toISOString().split('T')[1].slice(0, 12)}
                      </span>
                    </div>

                    {/* from → to */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span style={{ color: '#2563eb', maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ev.from}>
                        {fromLabel}
                      </span>
                      <GitCommit size={10} color="#cbd5e1" style={{ flexShrink: 0 }} />
                      <span style={{ color: '#db2777', maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={ev.to}>
                        {toLabel}
                      </span>
                    </div>

                    {/* Route info if available */}
                    {ev.metadata?.route && (
                      <div style={{ fontSize: 9, color: '#94a3b8', marginTop: 3 }}>
                        📍 {ev.metadata.route}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* CSS keyframes injected globally */}
      <style>{`
        @keyframes pulseGreen {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
        @keyframes pulse-ring {
          0% { box-shadow: 0 0 0 0 rgba(59,130,246,0.4); }
          70% { box-shadow: 0 0 0 12px rgba(59,130,246,0); }
          100% { box-shadow: 0 0 0 0 rgba(59,130,246,0); }
        }
      `}</style>
    </div>
  );
}

export function RuntimeView() {
  return (
    <ReactFlowProvider>
      <RuntimeViewInner />
    </ReactFlowProvider>
  );
}

export { RuntimeViewInner };
