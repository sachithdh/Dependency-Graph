import React, { useState } from 'react';
import {
  X, File, PackageOpen, ArrowRight, ArrowLeft, AlertTriangle,
  ChevronDown, ChevronRight, Copy, Check, Layers, Tag, Scale,
  Zap, GitMerge, Code2,
} from 'lucide-react';
import { type Node, type Edge } from '@xyflow/react';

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

interface SidebarProps {
  selectedNode: Node | null;
  edges: Edge[];
  onClose: () => void;
  meta: Meta | null;
  onNodeSelect: (id: string) => void;
}

// ── Stat pill ──────────────────────────────────────────────────────────────
const StatPill = ({ value, label, color }: { value: number | string; label: string; color: string }) => (
  <div style={{
    flex: 1,
    background: `${color}08`,
    border: `1px solid ${color}20`,
    borderRadius: 8,
    padding: '8px 10px',
    textAlign: 'center',
    minWidth: 0,
  }}>
    <div style={{ fontSize: 18, fontWeight: 700, color, lineHeight: 1 }}>{value}</div>
    <div style={{ fontSize: 9, color: '#9ca3af', marginTop: 3, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</div>
  </div>
);

// ── Info row ─────────────────────────────────────────────────────────────────
const InfoRow = ({ icon: Icon, label, value, color = '#6b7280', mono = false }: {
  icon: React.ElementType; label: string; value: string | number | null | undefined;
  color?: string; mono?: boolean;
}) => {
  if (!value && value !== 0) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid rgba(0,0,0,0.04)' }}>
      <Icon size={11} style={{ color, flexShrink: 0 }} />
      <span style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', flexShrink: 0, width: 54 }}>{label}</span>
      <span style={{
        fontSize: 11, color: '#374151', flex: 1,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontFamily: mono ? "'JetBrains Mono', monospace" : 'inherit',
      }}>{value}</span>
    </div>
  );
};

// ── Depth badge ───────────────────────────────────────────────────────────────
const DepthBadge = ({ depth }: { depth: number }) => {
  const colors = [
    { bg: '#3b82f6', text: 'Direct' },
    { bg: '#6366f1', text: 'L2' },
    { bg: '#8b5cf6', text: 'L3' },
    { bg: '#a78bfa', text: 'L4' },
    { bg: '#c4b5fd', text: 'L5+' },
  ];
  const idx = Math.min(depth - 1, colors.length - 1);
  const { bg } = colors[idx];
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 3,
      padding: '2px 8px', borderRadius: 99,
      background: `${bg}15`, border: `1px solid ${bg}30`,
      fontSize: 10, fontWeight: 700, color: bg, letterSpacing: '0.04em',
    }}>
      <Layers size={9} />
      {depth === 1 ? 'Direct' : `Depth ${depth}`}
    </span>
  );
};

// ── Node link button ────────────────────────────────────────────────────────
const NodeLink = ({ id, onSelect, color, subtitle }: {
  id: string; onSelect: (id: string) => void; color: string; subtitle?: string;
}) => (
  <button
    onClick={() => onSelect(id)}
    style={{
      width: '100%',
      display: 'flex', alignItems: 'center', gap: 6,
      padding: '6px 8px',
      background: 'transparent',
      border: '1px solid rgba(0,0,0,0.07)',
      borderRadius: 6, cursor: 'pointer', textAlign: 'left',
      color: '#374151', transition: 'all 0.12s', fontFamily: 'inherit',
    }}
    onMouseEnter={e => {
      (e.currentTarget as HTMLButtonElement).style.background = `${color}0a`;
      (e.currentTarget as HTMLButtonElement).style.borderColor = `${color}40`;
    }}
    onMouseLeave={e => {
      (e.currentTarget as HTMLButtonElement).style.background = 'transparent';
      (e.currentTarget as HTMLButtonElement).style.borderColor = 'rgba(0,0,0,0.07)';
    }}
  >
    <span style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0 }} />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#374151',
      }}>
        {id.split('/').pop()}
      </div>
      {subtitle && (
        <div style={{ fontSize: 9, color: '#9ca3af', marginTop: 1 }}>{subtitle}</div>
      )}
    </div>
    <ChevronRight size={11} style={{ color: '#9ca3af', flexShrink: 0 }} />
  </button>
);

// ── Collapsible section ─────────────────────────────────────────────────────
const CollapsibleSection = ({
  title, count, color, icon: Icon, children, defaultOpen = true,
}: {
  title: string; count: number; color: string; icon: React.ElementType;
  children: React.ReactNode; defaultOpen?: boolean;
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        onClick={() => setOpen(v => !v)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 6,
          marginBottom: open ? 7 : 0,
          background: 'none', border: 'none', cursor: 'pointer', padding: 0,
        }}
      >
        <Icon size={12} style={{ color, flexShrink: 0 }} />
        <span style={{ fontSize: 10, fontWeight: 700, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.08em', flex: 1, textAlign: 'left' }}>
          {title}
        </span>
        <span style={{
          background: `${color}15`, color,
          border: `1px solid ${color}30`,
          padding: '1px 7px', borderRadius: 99,
          fontSize: 10, fontWeight: 600,
        }}>{count}</span>
        {open
          ? <ChevronDown size={11} style={{ color: '#9ca3af' }} />
          : <ChevronRight size={11} style={{ color: '#9ca3af' }} />
        }
      </button>
      {open && <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>{children}</div>}
    </div>
  );
};

const Divider = () => (
  <div style={{ height: 1, background: 'rgba(0,0,0,0.06)', margin: '2px 0' }} />
);

// ── Main sidebar component ──────────────────────────────────────────────────
export const Sidebar: React.FC<SidebarProps> = ({ selectedNode, edges, onClose, meta, onNodeSelect }) => {
  const [copied, setCopied] = useState(false);

  const copyId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // ── Empty state: project overview ───────────────────────────────────────
  if (!selectedNode) {
    if (!meta) return null;
    return (
      <div
        className="slide-in-right node-panel"
        style={{
          position: 'absolute', top: 68, right: 16, width: 280,
          zIndex: 20, borderRadius: 12, overflow: 'hidden',
          fontFamily: 'Inter, sans-serif',
        }}
      >
        {/* Header */}
        <div style={{
          padding: '14px 16px 10px',
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          background: 'rgba(0,0,0,0.02)',
        }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#111827', marginBottom: 1 }}>Project Overview</div>
          {meta.analyzedDir && (
            <div style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: 10, color: '#9ca3af',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              marginTop: 4,
            }} title={meta.analyzedDir}>
              {meta.analyzedDir}
            </div>
          )}
          {meta.lockFileFound !== undefined && (
            <div style={{
              marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 4,
              padding: '2px 7px', borderRadius: 99,
              background: meta.lockFileFound ? 'rgba(16,185,129,0.08)' : 'rgba(245,158,11,0.08)',
              border: `1px solid ${meta.lockFileFound ? 'rgba(16,185,129,0.25)' : 'rgba(245,158,11,0.3)'}`,
              fontSize: 9, fontWeight: 600,
              color: meta.lockFileFound ? '#059669' : '#d97706',
            }}>
              {meta.lockFileFound ? '✓ Transitive deps resolved' : '⚠ No lock file — shallow only'}
            </div>
          )}
        </div>

        {/* Stats grid */}
        <div style={{ padding: '12px 14px', display: 'flex', gap: 6 }}>
          <StatPill value={meta.totalFiles} label="Files" color="#3b82f6" />
          <StatPill value={meta.totalDirectPackages ?? meta.totalPackages} label="Direct" color="#10b981" />
          <StatPill value={meta.totalTransitivePackages ?? 0} label="Transitive" color="#8b5cf6" />
        </div>
        <div style={{ padding: '0 14px 12px', display: 'flex', gap: 6 }}>
          <StatPill value={meta.totalEdges} label="Edges" color="#6366f1" />
          <StatPill value={meta.circularDeps} label="Cyclic" color={meta.circularDeps > 0 ? '#ef4444' : '#9ca3af'} />
        </div>

        {/* Depth legend */}
        <div style={{
          padding: '10px 14px',
          borderTop: '1px solid rgba(0,0,0,0.05)',
          background: 'rgba(0,0,0,0.015)',
        }}>
          <div style={{ fontSize: 9, fontWeight: 700, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 7 }}>
            Dependency Depth
          </div>
          {[
            { depth: 1, label: 'Direct (your package.json)', color: '#3b82f6' },
            { depth: 2, label: 'Level 2 transitive', color: '#6366f1' },
            { depth: 3, label: 'Level 3 transitive', color: '#8b5cf6' },
            { depth: 4, label: 'Level 4+', color: '#a78bfa' },
          ].map(({ depth, label, color }) => (
            <div key={depth} style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <div style={{ width: 8, height: 8, borderRadius: '50%', background: color, flexShrink: 0 }} />
              <span style={{ fontSize: 10, color: '#6b7280' }}>{label}</span>
            </div>
          ))}
        </div>

        {/* Hint */}
        <div style={{
          padding: '10px 14px 13px',
          borderTop: '1px solid rgba(0,0,0,0.05)',
          fontSize: 11, color: '#9ca3af', textAlign: 'center', lineHeight: 1.5,
        }}>
          Click any node to inspect its dependencies
        </div>

        {meta.generatedAt && (
          <div style={{
            padding: '8px 14px',
            borderTop: '1px solid rgba(0,0,0,0.05)',
            fontSize: 9, color: '#d1d5db', textAlign: 'center',
            fontFamily: "'JetBrains Mono', monospace",
          }}>
            Generated {new Date(meta.generatedAt).toLocaleString()}
          </div>
        )}
      </div>
    );
  }

  // ── Node detail panel ──────────────────────────────────────────────────
  const { data } = selectedNode;
  const isFile     = data.type === 'file';
  const isPkg      = data.type === 'package';
  const isCircular = data.circular;
  const isDirect   = (data as any).isDirect as boolean | undefined;
  const isDev      = (data as any).isDev as boolean | undefined;
  const depth      = (data as any).depth as number | undefined;
  const version    = (data as any).version as string | undefined;
  const license    = (data as any).license as string | null | undefined;
  const usedBy     = (data as any).usedBy as string[] | undefined;
  const isUsedInSource = (data as any).isUsedInSource as boolean | undefined;

  const accentColor = isCircular ? '#ef4444' : isPkg
    ? (isDirect ? '#10b981' : depth && depth > 3 ? '#a78bfa' : depth && depth > 2 ? '#8b5cf6' : '#6366f1')
    : '#3b82f6';

  const badgeText = isCircular ? 'Circular' : isFile ? ((data.ext as string) || 'File') : (isDirect ? 'Direct Dep' : 'Transitive');

  // Edges from the graph
  const outgoing = edges.filter(e => e.source === selectedNode.id && !e.hidden);
  const incoming = edges.filter(e => e.target === selectedNode.id && !e.hidden);

  // Categorize edges
  const pkgDeps = outgoing.filter(e => (e.data as any)?.edgeType === 'pkg-dep' || (e.data as any)?.edgeType === 'pkg-dep-optional');
  const fileImports = outgoing.filter(e => (e.data as any)?.edgeType === 'file-import' || (!isPkg && isFile));
  const pkgUses = outgoing.filter(e => (e.data as any)?.edgeType === 'pkg-use');

  const pathParts = (data.id as string).split('/');
  const fileName  = pathParts.pop() || '';
  const dirPath   = pathParts.join('/');

  return (
    <div
      className="slide-in-right node-panel"
      style={{
        position: 'absolute', top: 68, right: 16, width: 298,
        maxHeight: 'calc(100vh - 100px)',
        display: 'flex', flexDirection: 'column',
        zIndex: 20, borderRadius: 12, overflow: 'hidden',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      {/* ── Panel Header ── */}
      <div style={{
        padding: '12px 14px 10px',
        borderBottom: '1px solid rgba(0,0,0,0.07)',
        background: 'rgba(0,0,0,0.015)',
        flexShrink: 0,
      }}>
        {/* Title row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Badges row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 5, flexWrap: 'wrap' }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                padding: '2px 8px', borderRadius: 99,
                background: `${accentColor}12`, border: `1px solid ${accentColor}30`,
                fontSize: 10, fontWeight: 600, color: accentColor,
                textTransform: 'uppercase', letterSpacing: '0.05em', flexShrink: 0,
              }}>
                {isCircular ? <AlertTriangle size={9} /> : isFile ? <File size={9} /> : <PackageOpen size={9} />}
                {badgeText}
              </span>

              {isPkg && depth !== undefined && <DepthBadge depth={depth} />}

              {isDev && (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 3,
                  padding: '2px 7px', borderRadius: 99,
                  background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.25)',
                  fontSize: 9, fontWeight: 600, color: '#d97706',
                }}>
                  dev
                </span>
              )}

              {isPkg && isUsedInSource && (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 3,
                  padding: '2px 7px', borderRadius: 99,
                  background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.25)',
                  fontSize: 9, fontWeight: 600, color: '#059669',
                }}>
                  <Code2 size={8} /> used
                </span>
              )}
            </div>

            {/* Name */}
            <div style={{
              fontSize: 13, fontWeight: 700, color: '#111827',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              fontFamily: "'JetBrains Mono', monospace",
            }} title={fileName}>
              {fileName || data.id as string}
            </div>

            {/* Dir path */}
            {dirPath && (
              <div style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: 9.5, color: '#9ca3af', marginTop: 2,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {dirPath}/
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            <button
              onClick={() => copyId(data.id as string)}
              style={{
                width: 26, height: 26, borderRadius: 6,
                background: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.09)',
                cursor: 'pointer', color: '#9ca3af',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.12s',
              }}
              title="Copy path"
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(0,0,0,0.07)'; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(0,0,0,0.04)'; }}
            >
              {copied ? <Check size={12} style={{ color: '#10b981' }} /> : <Copy size={12} />}
            </button>
            <button
              onClick={onClose}
              style={{
                width: 26, height: 26, borderRadius: 6,
                background: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.09)',
                cursor: 'pointer', color: '#9ca3af',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                transition: 'all 0.12s',
              }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(0,0,0,0.07)'; }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'rgba(0,0,0,0.04)'; }}
            >
              <X size={13} />
            </button>
          </div>
        </div>

        {/* Package metadata */}
        {isPkg && (
          <div style={{ marginTop: 10 }}>
            <InfoRow icon={Tag} label="Version" value={version} mono color="#6366f1" />
            <InfoRow icon={Scale} label="License" value={license} color="#10b981" />
          </div>
        )}

        {/* Connection count pills */}
        <div style={{ marginTop: 8, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {outgoing.length > 0 && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '3px 8px', borderRadius: 99,
              background: 'rgba(139,92,246,0.08)', border: '1px solid rgba(139,92,246,0.2)',
              fontSize: 10, fontWeight: 600, color: '#7c3aed',
            }}>
              <ArrowRight size={10} /> {outgoing.length} out
            </div>
          )}
          {incoming.length > 0 && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 4,
              padding: '3px 8px', borderRadius: 99,
              background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)',
              fontSize: 10, fontWeight: 600, color: '#059669',
            }}>
              <ArrowLeft size={10} /> {incoming.length} in
            </div>
          )}
          {outgoing.length === 0 && incoming.length === 0 && (
            <span style={{ fontSize: 10, color: '#9ca3af' }}>No visible connections</span>
          )}
        </div>
      </div>

      {/* ── Panel Body ── */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 14 }}>

        {/* Source files that use this package */}
        {isPkg && usedBy && usedBy.length > 0 && (
          <>
            <CollapsibleSection title="Used In Source" count={usedBy.length} color="#3b82f6" icon={Code2}>
              {usedBy.map(fileId => (
                <NodeLink key={fileId} id={fileId} onSelect={onNodeSelect} color="#3b82f6" />
              ))}
            </CollapsibleSection>
            <Divider />
          </>
        )}

        {/* Outgoing: Package's own dependencies */}
        {isPkg && pkgDeps.length > 0 && (
          <>
            <CollapsibleSection title="Package Deps" count={pkgDeps.length} color="#8b5cf6" icon={GitMerge}>
              {pkgDeps.map(dep => (
                <NodeLink
                  key={dep.id}
                  id={dep.target as string}
                  onSelect={onNodeSelect}
                  color="#8b5cf6"
                  subtitle={(dep.data as any)?.edgeType === 'pkg-dep-optional' ? 'optional' : undefined}
                />
              ))}
            </CollapsibleSection>
            <Divider />
          </>
        )}

        {/* File imports packages */}
        {isFile && pkgUses.length > 0 && (
          <>
            <CollapsibleSection title="Imports Packages" count={pkgUses.length} color="#10b981" icon={PackageOpen}>
              {pkgUses.map(dep => (
                <NodeLink key={dep.id} id={dep.target as string} onSelect={onNodeSelect} color="#10b981" />
              ))}
            </CollapsibleSection>
            <Divider />
          </>
        )}

        {/* File imports files */}
        {isFile && fileImports.filter(e => (e.data as any)?.edgeType === 'file-import').length > 0 && (
          <>
            <CollapsibleSection
              title="Imports Files"
              count={fileImports.filter(e => (e.data as any)?.edgeType === 'file-import').length}
              color="#3b82f6"
              icon={ArrowRight}
            >
              {fileImports
                .filter(e => (e.data as any)?.edgeType === 'file-import')
                .map(dep => (
                  <NodeLink key={dep.id} id={dep.target as string} onSelect={onNodeSelect} color="#3b82f6" />
                ))}
            </CollapsibleSection>
            <Divider />
          </>
        )}

        {/* Incoming: who depends on this */}
        {incoming.length > 0 && (
          <CollapsibleSection
            title={isPkg ? 'Depended On By' : 'Imported By'}
            count={incoming.length}
            color="#059669"
            icon={ArrowLeft}
            defaultOpen={incoming.length <= 8}
          >
            {incoming.map(dep => (
              <NodeLink key={dep.id} id={dep.source as string} onSelect={onNodeSelect} color="#059669" />
            ))}
          </CollapsibleSection>
        )}

        {/* Fallback: generic outgoing */}
        {!isPkg && outgoing.filter(e => {
          const et = (e.data as any)?.edgeType;
          return !et || (et !== 'file-import' && et !== 'pkg-use');
        }).length > 0 && (
          <>
            <Divider />
            <CollapsibleSection
              title="Depends On"
              count={outgoing.filter(e => {
                const et = (e.data as any)?.edgeType;
                return !et || (et !== 'file-import' && et !== 'pkg-use');
              }).length}
              color="#7c3aed"
              icon={ArrowRight}
            >
              {outgoing.filter(e => {
                const et = (e.data as any)?.edgeType;
                return !et || (et !== 'file-import' && et !== 'pkg-use');
              }).map(dep => (
                <NodeLink key={dep.id} id={dep.target as string} onSelect={onNodeSelect} color="#7c3aed" />
              ))}
            </CollapsibleSection>
          </>
        )}

        {outgoing.length === 0 && incoming.length === 0 && (
          <div style={{ textAlign: 'center', color: '#9ca3af', fontSize: 12, paddingTop: 12 }}>
            No visible connections
          </div>
        )}

        {/* Transitive chain note */}
        {isPkg && depth !== undefined && depth > 1 && (
          <div style={{
            marginTop: 4, padding: '8px 10px',
            background: 'rgba(99,102,241,0.05)',
            border: '1px solid rgba(99,102,241,0.15)',
            borderRadius: 7, fontSize: 10.5, color: '#6366f1', lineHeight: 1.5,
          }}>
            <Zap size={11} style={{ display: 'inline', marginRight: 4 }} />
            This is a <strong>depth-{depth} transitive</strong> dependency.
            It is not directly in your package.json but is pulled in by another package.
          </div>
        )}
      </div>
    </div>
  );
};
