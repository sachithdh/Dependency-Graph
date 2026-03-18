import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  SelectionMode,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Search, Loader2, GitBranch, Package, File, AlertTriangle,
  ArrowLeftRight, RefreshCw, X, FolderOpen, LayoutGrid, Filter, Info,
} from 'lucide-react';
import { CustomNode } from './CustomNode';
import { Sidebar } from './Sidebar';
import { getLayoutedElements } from './layout';
import { RuntimeView } from './RuntimeView';

const nodeTypes = { custom: CustomNode };

interface Meta {
  totalFiles: number;
  totalPackages: number;
  totalDirectPackages: number;
  totalTransitivePackages: number;
  totalEdges: number;
  circularDeps: number;
  analyzedDir?: string;
  generatedAt?: string;
  lockFileFound?: boolean;
}

interface FilterState {
  showFiles: boolean;
  showPackages: boolean;
  showCircular: boolean;
  showTransitive: boolean;
  maxDepth: number;
}

// ── Color config per node extension ──────────────────────────────────────
const ENTITY_COLORS: Record<string, string> = {
  '.tsx':     '#3b82f6',
  '.ts':      '#6366f1',
  '.jsx':     '#0ea5e9',
  '.js':      '#f59e0b',
  '.mjs':     '#f59e0b',
  '.cjs':     '#f59e0b',
  'package':  '#10b981',
  'circular': '#ef4444',
};


// ── Toast ─────────────────────────────────────────────────────────────────
const Toast = ({ message, type }: { message: string; type: 'info' | 'warn' | 'error' }) => {
  const colors = { info: '#3b82f6', warn: '#f59e0b', error: '#ef4444' };
  return (
    <div className="slide-in-up" style={{
      position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)',
      background: 'rgba(255,255,255,0.98)',
      border: `1px solid ${colors[type]}30`,
      borderLeft: `3px solid ${colors[type]}`,
      borderRadius: 8,
      padding: '9px 16px',
      fontSize: 12,
      color: '#374151',
      backdropFilter: 'blur(16px)',
      zIndex: 9999,
      boxShadow: '0 4px 24px rgba(0,0,0,0.12)',
      maxWidth: 380,
      fontFamily: 'Inter, sans-serif',
    }}>
      {message}
    </div>
  );
};

// ── Key badge ─────────────────────────────────────────────────────────────
const CmdBadge = ({ label }: { label: string }) => (
  <kbd style={{
    display: 'inline-block',
    padding: '1px 5px',
    background: 'rgba(0,0,0,0.06)',
    border: '1px solid rgba(0,0,0,0.12)',
    borderRadius: 4,
    fontSize: 10,
    fontFamily: "'JetBrains Mono', monospace",
    color: '#6b7280',
  }}>{label}</kbd>
);

// ── How-to Modal ─────────────────────────────────────────────────────────
const LoadProjectModal = ({ onClose }: { onClose: () => void }) => (
  <div style={{
    position: 'fixed', inset: 0,
    background: 'rgba(0,0,0,0.35)',
    backdropFilter: 'blur(4px)',
    zIndex: 10000,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  }} onClick={onClose}>
    <div className="slide-in-up" onClick={e => e.stopPropagation()} style={{
      width: 500,
      background: '#ffffff',
      border: '1px solid rgba(0,0,0,0.1)',
      borderRadius: 14,
      padding: 24,
      boxShadow: '0 20px 60px rgba(0,0,0,0.18)',
      fontFamily: 'Inter, sans-serif',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 34, height: 34, borderRadius: 9,
            background: 'linear-gradient(135deg, #3b82f6, #0ea5e9)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 2px 10px rgba(59,130,246,0.35)',
          }}>
            <FolderOpen size={16} color="#fff" />
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>Analyze Any Project</div>
            <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 1 }}>JavaScript &amp; TypeScript</div>
          </div>
        </div>
        <button onClick={onClose} style={{
          width: 28, height: 28, borderRadius: 7,
          background: 'rgba(0,0,0,0.05)', border: '1px solid rgba(0,0,0,0.09)',
          cursor: 'pointer', color: '#6b7280',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}><X size={14} /></button>
      </div>

      <p style={{ margin: '0 0 16px', fontSize: 12.5, color: '#6b7280', lineHeight: 1.7 }}>
        Run one of the commands below in your terminal, then refresh this page to load the new graph.
      </p>

      {[
        { step: '1', title: 'Default — analyzes ./src', code: 'npm run analyze' },
        { step: '2', title: 'Custom directory',         code: 'node analyze.js /path/to/project' },
        { step: '3', title: 'Refresh the browser',      code: null },
      ].map(({ step, title, code }) => (
        <div key={step} style={{
          display: 'flex', gap: 12, marginBottom: 10,
          padding: '12px 14px',
          background: 'rgba(0,0,0,0.02)',
          border: '1px solid rgba(0,0,0,0.07)',
          borderRadius: 9,
        }}>
          <div style={{
            width: 22, height: 22, borderRadius: '50%',
            background: 'linear-gradient(135deg, #3b82f6, #0ea5e9)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0,
          }}>{step}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 12.5, color: '#111827', marginBottom: code ? 5 : 0 }}>{title}</div>
            {code && (
              <code style={{
                display: 'block',
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: 12, color: '#1d4ed8',
                background: 'rgba(59,130,246,0.07)',
                border: '1px solid rgba(59,130,246,0.15)',
                borderRadius: 6,
                padding: '5px 9px',
              }}>{code}</code>
            )}
          </div>
        </div>
      ))}

      <div style={{
        marginTop: 6, padding: '9px 12px',
        background: 'rgba(245,158,11,0.06)',
        border: '1px solid rgba(245,158,11,0.2)',
        borderRadius: 7, fontSize: 11.5, color: '#92400e',
        display: 'flex', alignItems: 'flex-start', gap: 7,
      }}>
        <Info size={13} style={{ color: '#d97706', flexShrink: 0, marginTop: 1 }} />
        <span>Supports <strong style={{ color: '#b45309' }}>.js, .jsx, .ts, .tsx, .mjs, .cjs</strong> — ESM &amp; CommonJS.</span>
      </div>
    </div>
  </div>
);

// ── Filter chips ─────────────────────────────────────────────────────────
const FilterBar = ({ filters, onChange }: { filters: FilterState; onChange: (f: FilterState) => void }) => {
  const chips = [
    { key: 'showFiles',    label: 'Files',       icon: File,          color: '#3b82f6' },
    { key: 'showPackages', label: 'Packages',    icon: Package,       color: '#10b981' },
    { key: 'showTransitive', label: 'Transitive', icon: ArrowLeftRight, color: '#8b5cf6' },
    { key: 'showCircular', label: 'Circular',    icon: AlertTriangle, color: '#ef4444' },
  ] as const;

  return (
    <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
      {chips.map(({ key, label, icon: Icon, color }) => {
        const active = filters[key as keyof FilterState] as boolean;
        return (
          <button
            key={key}
            onClick={() => onChange({ ...filters, [key]: !active })}
            style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '4px 10px', borderRadius: 99,
              border: `1px solid ${active ? color + '40' : 'rgba(0,0,0,0.1)'}`,
              background: active ? `${color}0c` : 'transparent',
              color: active ? color : '#9ca3af',
              cursor: 'pointer', fontSize: 11, fontWeight: 600,
              transition: 'all 0.12s', fontFamily: 'Inter, sans-serif',
            }}
          >
            <Icon size={11} />{label}
          </button>
        );
      })}
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginLeft: 4 }}>
        <span style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600 }}>Max depth:</span>
        {[1, 2, 3, 4, 99].map(d => (
          <button
            key={d}
            onClick={() => onChange({ ...filters, maxDepth: d })}
            style={{
              padding: '2px 8px', borderRadius: 99,
              border: `1px solid ${filters.maxDepth === d ? '#8b5cf640' : 'rgba(0,0,0,0.1)'}`,
              background: filters.maxDepth === d ? '#8b5cf60c' : 'transparent',
              color: filters.maxDepth === d ? '#8b5cf6' : '#9ca3af',
              cursor: 'pointer', fontSize: 11, fontWeight: 600,
              fontFamily: 'Inter, sans-serif',
            }}
          >
            {d === 99 ? 'All' : d}
          </button>
        ))}
      </div>
    </div>
  );
};

// ── Entity legend ─────────────────────────────────────────────────────────
const EntityLegend = ({ nodes }: { nodes: Node[] }) => {
  const seenExts = new Set<string>();
  const seenPkgDepths = new Set<number>();
  let hasCircular = false;

  const EXT_LABELS: Record<string, string> = {
    '.tsx': '.tsx', '.ts': '.ts', '.jsx': '.jsx',
    '.js': '.js', '.mjs': '.mjs', '.cjs': '.cjs',
  };

  nodes.forEach(n => {
    if (n.hidden) return;
    const data = n.data as any;
    if (data.circular) hasCircular = true;
    if (data.type === 'file' && data.ext) seenExts.add(data.ext);
    if (data.type === 'package') {
      const depth = data.depth ?? (data.isDirect ? 1 : 2);
      seenPkgDepths.add(Math.min(depth, 4));
    }
  });

  const hasAnyContent = seenExts.size > 0 || seenPkgDepths.size > 0 || hasCircular;
  if (!hasAnyContent) return null;

  const depthEntries = [
    { depth: 1, color: '#10b981', label: 'Direct pkg' },
    { depth: 2, color: '#6366f1', label: 'Depth 2' },
    { depth: 3, color: '#8b5cf6', label: 'Depth 3' },
    { depth: 4, color: '#a78bfa', label: 'Depth 4+' },
  ].filter(e => seenPkgDepths.has(e.depth));

  return (
    <div className="glass-panel" style={{
      position: 'absolute', bottom: 16, left: 12, zIndex: 10,
      padding: '10px 14px', borderRadius: 10,
      pointerEvents: 'none',
    }}>
      {depthEntries.length > 0 && (
        <>
          <div style={{ fontSize: 9, fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>
            Pkg Depth
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: seenExts.size > 0 ? 10 : 0 }}>
            {depthEntries.map(({ color, label }) => (
              <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: '#374151', fontWeight: 500 }}>{label}</span>
              </div>
            ))}
          </div>
        </>
      )}
      {seenExts.size > 0 && (
        <>
          <div style={{ fontSize: 9, fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>
            File Types
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {[...seenExts].map(ext => (
              <div key={ext} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: ENTITY_COLORS[ext] || '#6b7280', flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: '#374151', fontWeight: 500 }}>{EXT_LABELS[ext] || ext}</span>
              </div>
            ))}
            {hasCircular && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#ef4444', flexShrink: 0 }} />
                <span style={{ fontSize: 11, color: '#374151', fontWeight: 500 }}>Circular</span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

// ── Main flow component ──────────────────────────────────────────────────
function FlowInner() {
  const [rawNodes, setRawNodes] = useState<any[]>([]);
  const [rawEdges, setRawEdges] = useState<any[]>([]);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesState] = useEdgesState<Edge>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [layout, setLayout] = useState<'LR' | 'TB'>('LR');
  const [meta, setMeta] = useState<Meta | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'warn' | 'error' } | null>(null);
  const [filters, setFilters] = useState<FilterState>({ showFiles: true, showPackages: true, showCircular: true, showTransitive: true, maxDepth: 99 });
  const [showFilters, setShowFilters] = useState(false);
  const [activeTab, setActiveTab] = useState<'static' | 'runtime'>('static');
  const searchRef = useRef<HTMLInputElement>(null);
  const { fitView } = useReactFlow();

  const showToast = (msg: string, type: 'info' | 'warn' | 'error' = 'info') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Load graph data
  useEffect(() => {
    fetch('/graph.json')
      .then(res => {
        if (!res.ok) throw new Error('graph.json not found — run npm run analyze first');
        return res.json();
      })
      .then(data => {
        setMeta(data.meta || null);
        setRawNodes(data.nodes || []);
        setRawEdges(data.edges || []);
        setLoading(false);
        if (data.meta?.circularDeps > 0) {
          showToast(`⚠️ ${data.meta.circularDeps} circular dependencies detected`, 'warn');
        }
      })
      .catch(err => {
        setError(err.message);
        setLoading(false);
      });
  }, []);

  // Build graph
  const buildGraph = useCallback((raw: any[], rawEdgeList: any[], dir: 'LR' | 'TB', f: FilterState) => {
    const filteredNodes = raw.filter(n => {
      if (n.circular && !f.showCircular) return false;
      if (n.type === 'file' && !f.showFiles) return false;
      if ((n.type === 'package' || n.type === 'dependency') && !f.showPackages) return false;
      // Filter transitive deps based on depth
      if (n.type === 'package' && !n.isDirect && !f.showTransitive) return false;
      if (n.type === 'package' && n.depth !== undefined && n.depth > f.maxDepth) return false;
      return true;
    });
    const nodeIds = new Set(filteredNodes.map((n: any) => n.id));

    const initialNodes: Node[] = filteredNodes.map((n: any) => {
      const isPkg = n.type === 'package' || n.type === 'dependency';
      const depth = n.depth ?? (n.isDirect ? 1 : 2);
      return {
        id: n.id,
        type: 'custom',
        position: { x: 0, y: 0 },
        data: {
          id: n.id,
          type: isPkg ? 'package' : n.type,
          ext: n.ext || '',
          circular: n.circular || false,
          // Package-specific metadata
          isDirect: n.isDirect ?? false,
          isDev: n.isDev ?? false,
          isOptional: n.isOptional ?? false,
          depth,
          version: n.version,
          license: n.license,
          usedBy: n.usedBy ?? [],
          isUsedInSource: n.isUsedInSource ?? false,
          name: n.name || n.id,
        },
      };
    });

    const initialEdges: Edge[] = rawEdgeList
      .filter(e => nodeIds.has(e.source) && nodeIds.has(e.target))
      .map((e: any, i: number) => {
        // Color edges by type
        const isPkgDep = e.edgeType === 'pkg-dep' || e.edgeType === 'pkg-dep-optional';
        const isFileImport = e.edgeType === 'file-import';
        const isPkgUse = e.edgeType === 'pkg-use';
        const baseColor = isPkgDep ? '#a78bfa' : isFileImport ? '#c8ccd4' : isPkgUse ? '#6ee7b7' : '#c8ccd4';
        return {
          id: `e${i}`,
          source: e.source,
          target: e.target,
          type: 'default',
          animated: false,
          style: { stroke: baseColor, strokeWidth: isPkgDep ? 1.5 : 2 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 10, height: 10,
            color: baseColor,
          },
          data: { edgeType: e.edgeType },
        };
      });

    const { nodes: ln, edges: le } = getLayoutedElements(initialNodes, initialEdges, dir);
    return { nodes: ln, edges: le };
  }, []);

  useEffect(() => {
    if (rawNodes.length === 0) return;
    const { nodes: n, edges: e } = buildGraph(rawNodes, rawEdges, layout, filters);
    setNodes(n);
    setEdges(e);
    setSelectedNodeId(null);
    setTimeout(() => fitView({ padding: 0.15, duration: 400 }), 100);
  }, [rawNodes, rawEdges, layout, filters, buildGraph, setNodes, setEdges, fitView]);

  // Highlight selected node + edges
  useEffect(() => {
    setNodes(nds => nds.map(n => ({
      ...n,
      data: { ...n.data, isSelected: n.id === selectedNodeId }
    })));

    setEdges(eds => eds.map(e => {
      const active   = e.source === selectedNodeId || e.target === selectedNodeId;
      const isOut    = e.source === selectedNodeId;
      const colorStr = isOut ? '#ec4899' : e.target === selectedNodeId ? '#f97316' : '#c8ccD4';
      return {
        ...e,
        type: 'default',
        style:    { stroke: colorStr, strokeWidth: active ? 3 : 2 },
        animated: active && isOut,
        markerEnd: {
          ...(typeof e.markerEnd === 'object' ? e.markerEnd : {}),
          color: colorStr,
        } as any,
        zIndex: active ? 10 : 0,
      };
    }));
  }, [selectedNodeId, setNodes, setEdges]);

  // Search filter
  useEffect(() => {
    if (!searchTerm.trim()) {
      setNodes(nds => nds.map(n => ({ ...n, hidden: false })));
      setEdges(eds => eds.map(e => ({ ...e, hidden: false })));
      return;
    }
    const lower = searchTerm.toLowerCase();
    const matchedIds = new Set<string>();
    setNodes(nds => nds.map(n => {
      const matches = n.id.toLowerCase().includes(lower);
      if (matches) matchedIds.add(n.id);
      return { ...n, hidden: !matches };
    }));
    setEdges(eds => eds.map(e => ({
      ...e,
      hidden: !(matchedIds.has(e.source) && matchedIds.has(e.target)),
    })));
  }, [searchTerm, setNodes, setEdges]);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape') {
        setSelectedNodeId(null);
        setSearchTerm('');
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const onNodeClick = useCallback((_: any, node: Node) => {
    setSelectedNodeId(node.id === selectedNodeId ? null : node.id);
  }, [selectedNodeId]);

  const onPaneClick = useCallback(() => setSelectedNodeId(null), []);

  const selectedNode = useMemo(() => nodes.find(n => n.id === selectedNodeId) || null, [nodes, selectedNodeId]);

  const handleNodeSelect = useCallback((id: string) => {
    setSelectedNodeId(id);
    const n = nodes.find(nd => nd.id === id);
    if (n) setTimeout(() => fitView({ nodes: [n], padding: 0.35, duration: 600 }), 50);
  }, [nodes, fitView]);

  const toggleLayout = () => {
    const next: 'LR' | 'TB' = layout === 'LR' ? 'TB' : 'LR';
    setLayout(next);
    showToast(`Layout: ${next === 'LR' ? 'Left → Right' : 'Top → Bottom'}`, 'info');
  };

  const visibleCount = nodes.filter(n => !n.hidden).length;

  // ── Loading ──────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div style={{
        width: '100%', height: '100%', background: '#f7f8fa',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 18,
      }}>
        <div style={{
          width: 64, height: 64, borderRadius: 18,
          background: 'linear-gradient(135deg, #3b82f6, #0ea5e9)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: '0 4px 24px rgba(59,130,246,0.4)',
          animation: 'pulse-ring 2s infinite',
        }}>
          <GitBranch size={28} color="#fff" />
        </div>
        <div style={{ textAlign: 'center' }}>
          <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#111827' }}>Analyzing Dependencies</p>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: '#9ca3af' }}>Building your dependency graph…</p>
        </div>
        <Loader2 size={18} style={{ color: '#3b82f6', animation: 'spin 1s linear infinite' }} />
      </div>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────
  if (error) {
    return (
      <div style={{
        width: '100%', height: '100%', background: '#f7f8fa',
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 16, padding: 32,
      }}>
        <div style={{
          width: 56, height: 56, borderRadius: 14,
          background: 'rgba(239,68,68,0.08)', border: '1.5px solid rgba(239,68,68,0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <AlertTriangle size={24} style={{ color: '#ef4444' }} />
        </div>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#374151', textAlign: 'center', maxWidth: 360 }}>{error}</p>
        <button
          onClick={() => setShowModal(true)}
          style={{
            padding: '9px 18px',
            background: 'linear-gradient(135deg, #3b82f6, #0ea5e9)',
            border: 'none', borderRadius: 9,
            fontSize: 13, fontWeight: 600, color: '#fff',
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(59,130,246,0.4)',
            fontFamily: 'Inter, sans-serif',
          }}
        >
          How to Analyze a Project
        </button>
      </div>
    );
  }

  // ── Main layout ──────────────────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', background: '#f7f8fa', overflow: 'hidden' }}>

      {/* ── Top header (MIROFISH style) ── */}
      <header style={{
        height: 52,
        display: 'flex', alignItems: 'center',
        padding: '0 16px',
        background: 'rgba(255,255,255,0.97)',
        borderBottom: '1px solid rgba(0,0,0,0.08)',
        flexShrink: 0,
        zIndex: 30,
        backdropFilter: 'blur(12px)',
        gap: 0,
      }}>
        {/* Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginRight: 8 }}>
          <div style={{
            width: 28, height: 28, borderRadius: 8,
            background: 'linear-gradient(135deg, #111827, #374151)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          }}>
            <GitBranch size={14} color="#fff" />
          </div>
          <span style={{
            fontSize: 14, fontWeight: 800, color: '#111827',
            letterSpacing: '-0.03em', fontFamily: 'Inter, sans-serif',
          }}>
            DepGraph
          </span>
        </div>

        {/* Vertical divider */}
        <div style={{ width: 1, height: 20, background: 'rgba(0,0,0,0.1)', marginRight: 8 }} />

        {/* Nav tabs */}
        <nav style={{ display: 'flex', alignItems: 'center', height: '100%', gap: 0, marginRight: 'auto' }}>
          <button 
            className={`nav-tab ${activeTab === 'static' ? 'active' : ''}`} 
            style={{ height: 52, marginBottom: -1 }}
            onClick={() => setActiveTab('static')}
          >
            Static Graph
          </button>
          <button 
            className={`nav-tab ${activeTab === 'runtime' ? 'active' : ''}`} 
            style={{ height: 52, marginBottom: -1 }}
            onClick={() => setActiveTab('runtime')}
          >
            Runtime Flow
          </button>
          {meta?.analyzedDir && (
            <button className="nav-tab" style={{ height: 52, marginBottom: -1 }}>
              {meta.analyzedDir.split('/').pop() || 'Project'}
            </button>
          )}
        </nav>

        {/* Center: search */}
        <div style={{ flex: 1, maxWidth: 300, margin: '0 12px', position: 'relative' }}>
          <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#9ca3af', pointerEvents: 'none' }} />
          <input
            ref={searchRef}
            type="text"
            placeholder="Search files or packages…"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            style={{
              width: '100%',
              background: 'rgba(0,0,0,0.04)',
              border: '1px solid rgba(0,0,0,0.1)',
              borderRadius: 7,
              padding: '5px 30px 5px 30px',
              fontSize: 12,
              color: '#111827',
              outline: 'none',
              transition: 'border-color 0.15s, box-shadow 0.15s',
              fontFamily: 'Inter, sans-serif',
            }}
            onFocus={e => {
              e.target.style.borderColor = '#3b82f6';
              e.target.style.boxShadow = '0 0 0 3px rgba(59,130,246,0.12)';
            }}
            onBlur={e => {
              e.target.style.borderColor = 'rgba(0,0,0,0.1)';
              e.target.style.boxShadow = 'none';
            }}
          />
          {searchTerm ? (
            <button
              onClick={() => setSearchTerm('')}
              style={{
                position: 'absolute', right: 7, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer', color: '#9ca3af',
                padding: 2, display: 'flex',
              }}
            ><X size={12} /></button>
          ) : (
            <div style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
              <CmdBadge label="⌘K" />
            </div>
          )}
        </div>

        {/* Right: controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {/* Stats pills */}
          {meta && (
            <div style={{ display: 'flex', gap: 4, marginRight: 4 }}>
              {[
                { val: meta.totalFiles,    icon: File,          color: '#3b82f6', tip: 'Source Files' },
                { val: meta.totalDirectPackages ?? meta.totalPackages, icon: Package, color: '#10b981', tip: 'Direct packages' },
                { val: meta.totalTransitivePackages ?? 0, icon: ArrowLeftRight, color: '#8b5cf6', tip: 'Transitive packages' },
                ...(meta.circularDeps > 0 ? [{ val: meta.circularDeps, icon: AlertTriangle, color: '#ef4444', tip: 'Circular' }] : []),
              ].map(({ val, icon: Icon, color, tip }, i) => (
                <div key={i} title={tip} style={{
                  display: 'flex', alignItems: 'center', gap: 4,
                  padding: '3px 9px', borderRadius: 99,
                  background: `${color}09`,
                  border: `1px solid ${color}22`,
                  fontSize: 11, fontWeight: 600, color,
                }}>
                  <Icon size={10} /> {val}
                </div>
              ))}
            </div>
          )}

          <div style={{ width: 1, height: 20, background: 'rgba(0,0,0,0.08)' }} />

          {/* Filter */}
          <button
            className={`header-btn${showFilters ? ' active' : ''}`}
            onClick={() => setShowFilters(v => !v)}
            title="Toggle filters"
          >
            <Filter size={12} /> Filter
          </button>

          {/* Layout */}
          <button
            className="header-btn"
            onClick={toggleLayout}
            title={`Switch to ${layout === 'LR' ? 'Top–Bottom' : 'Left–Right'} layout`}
          >
            {layout === 'LR' ? <LayoutGrid size={12} /> : <ArrowLeftRight size={12} />}
            {layout === 'LR' ? 'TB' : 'LR'}
          </button>

          {/* Fit view */}
          <button
            className="header-btn"
            onClick={() => fitView({ padding: 0.15, duration: 400 })}
            title="Fit view"
          >
            <RefreshCw size={12} />
          </button>

          {/* New project */}
          <button
            onClick={() => setShowModal(true)}
            style={{
              display: 'flex', alignItems: 'center', gap: 5,
              padding: '5px 11px',
              background: '#111827',
              border: 'none', borderRadius: 7,
              cursor: 'pointer', color: '#fff',
              fontSize: 12, fontWeight: 600,
              fontFamily: 'Inter, sans-serif',
              transition: 'all 0.15s',
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = '#1f2937'; }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = '#111827'; }}
          >
            <FolderOpen size={12} /> New Project
          </button>
        </div>
      </header>

      {/* ── Sub-filter bar ── */}
      {showFilters && (
        <div style={{
          height: 38, padding: '0 16px',
          background: 'rgba(255,255,255,0.95)',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          display: 'flex', alignItems: 'center', gap: 12,
          flexShrink: 0, zIndex: 29,
        }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
            Show:
          </span>
          <FilterBar filters={filters} onChange={setFilters} />
          {searchTerm && (
            <span style={{
              marginLeft: 'auto', fontSize: 11, color: '#3b82f6',
              background: 'rgba(59,130,246,0.08)',
              padding: '2px 10px', borderRadius: 99,
              border: '1px solid rgba(59,130,246,0.2)',
            }}>
              {visibleCount} matches
            </span>
          )}
        </div>
      )}

      {/* ── Graph canvas or Runtime view ── */}
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        {activeTab === 'runtime' ? (
          <RuntimeView />
        ) : (
          <>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesState}
              onNodeClick={onNodeClick}
              onPaneClick={onPaneClick}
              nodeTypes={nodeTypes}
              fitView
              minZoom={0.04}
              maxZoom={2.5}
              selectionMode={SelectionMode.Partial}
              proOptions={{ hideAttribution: true }}
              style={{ background: '#f7f8fa' }}
            >
              <Background gap={24} size={1} color="#e5e7eb" variant={BackgroundVariant.Dots} />
              <Controls position="bottom-left" showInteractive={false} />
              <MiniMap
                nodeStrokeColor={n => {
                  if (n.data?.circular) return '#ef4444';
                  if (n.data?.type === 'file') return '#3b82f6';
                  return '#10b981';
                }}
                nodeColor={n => {
                  if (n.data?.circular) return 'rgba(239,68,68,0.3)';
                  if (n.data?.type === 'file') return 'rgba(59,130,246,0.25)';
                  return 'rgba(16,185,129,0.25)';
                }}
                maskColor="rgba(247,248,250,0.82)"
                style={{ backgroundColor: 'rgba(255,255,255,0.96)', border: '1px solid rgba(0,0,0,0.09)', borderRadius: 10 }}
                position="bottom-right"
                pannable zoomable
              />
            </ReactFlow>

            {/* ── Entity legend (bottom-left, above controls) ── */}
            <div style={{ position: 'absolute', bottom: 88, left: 12, zIndex: 10, pointerEvents: 'none' }}>
              <EntityLegend nodes={nodes} />
            </div>

            {/* ── Overlay hint bar (bottom, centered) ── */}
            {!selectedNodeId && (
              <div className="fade-in" style={{
                position: 'absolute', bottom: 18, left: '50%', transform: 'translateX(-50%)',
                zIndex: 15, pointerEvents: 'none',
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '6px 14px',
                background: 'rgba(255,255,255,0.9)',
                border: '1px solid rgba(0,0,0,0.08)',
                borderRadius: 99,
                boxShadow: '0 2px 12px rgba(0,0,0,0.08)',
                fontSize: 11, color: '#6b7280',
              }}>
                <span>Click node to inspect</span>
                <span style={{ color: '#d1d5db' }}>·</span>
                <CmdBadge label="⌘K" /><span>search</span>
                <span style={{ color: '#d1d5db' }}>·</span>
                <CmdBadge label="Esc" /><span>clear</span>
              </div>
            )}

            {/* ── Floating Sidebar / Node Detail panel ── */}
            <Sidebar
              selectedNode={selectedNode}
              edges={edges}
              onClose={() => setSelectedNodeId(null)}
              meta={meta}
              onNodeSelect={handleNodeSelect}
            />
          </>
        )}
      </div>

      {/* ── Modal ── */}
      {showModal && <LoadProjectModal onClose={() => setShowModal(false)} />}

      {/* ── Toast ── */}
      {toast && <Toast message={toast.msg} type={toast.type} />}
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <FlowInner />
    </ReactFlowProvider>
  );
}
