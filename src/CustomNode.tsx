import { Handle, Position } from '@xyflow/react';

// Color palette per file extension
const EXT_COLORS: Record<string, { dot: string; ring: string; label: string }> = {
  '.tsx': { dot: '#3b82f6', ring: 'rgba(59,130,246,0.25)', label: '#1d4ed8' },
  '.ts': { dot: '#6366f1', ring: 'rgba(99,102,241,0.25)', label: '#4338ca' },
  '.jsx': { dot: '#0ea5e9', ring: 'rgba(14,165,233,0.25)', label: '#0369a1' },
  '.js': { dot: '#f59e0b', ring: 'rgba(245,158,11,0.25)', label: '#b45309' },
  '.mjs': { dot: '#f59e0b', ring: 'rgba(245,158,11,0.25)', label: '#b45309' },
  '.cjs': { dot: '#f59e0b', ring: 'rgba(245,158,11,0.25)', label: '#b45309' },
  '.css': { dot: '#ec4899', ring: 'rgba(236,72,153,0.25)', label: '#9d174d' },
  '.json': { dot: '#10b981', ring: 'rgba(16,185,129,0.25)', label: '#065f46' },
};

// Depth-based package colors: direct → transitive levels
const PKG_DEPTH_COLORS: { dot: string; ring: string; label: string }[] = [
  { dot: '#10b981', ring: 'rgba(16,185,129,0.25)', label: '#065f46' },  // depth 1: direct
  { dot: '#6366f1', ring: 'rgba(99,102,241,0.22)', label: '#4338ca' },  // depth 2
  { dot: '#8b5cf6', ring: 'rgba(139,92,246,0.22)', label: '#6d28d9' },  // depth 3
  { dot: '#a78bfa', ring: 'rgba(167,139,250,0.22)', label: '#7c3aed' },  // depth 4
  { dot: '#c4b5fd', ring: 'rgba(196,181,253,0.22)', label: '#8b5cf6' },  // depth 5+
];

const CIRCULAR_COLOR = { dot: '#ef4444', ring: 'rgba(239,68,68,0.30)', label: '#991b1b' };
const DEFAULT_COLOR = { dot: '#6b7280', ring: 'rgba(107,114,128,0.2)', label: '#374151' };

const NODE_R = 30;   // circle radius in px
const LABEL_W = 150; // max label width

export const CustomNode = ({ data, isConnectable }: any) => {
  const isFile = data.type === 'file';
  const isPkg = data.type === 'package' || data.type === 'dependency';
  const isCircular = data.circular;
  const ext = (data.ext as string) || '';
  const depth = (data.depth as number) ?? 1;
  const isDirect = (data.isDirect as boolean) ?? false;

  // Pick node color
  let c;
  if (isCircular) {
    c = CIRCULAR_COLOR;
  } else if (isFile) {
    c = EXT_COLORS[ext] || DEFAULT_COLOR;
  } else if (isPkg) {
    const depthIdx = isDirect ? 0 : Math.min(depth - 1, PKG_DEPTH_COLORS.length - 1);
    c = PKG_DEPTH_COLORS[depthIdx];
  } else {
    c = DEFAULT_COLOR;
  }

  const isSelected = data.isSelected;
  const label = (data.id as string).split('/').pop() || data.id;
  const fullPath = data.id as string;

  // Slightly larger nodes for direct packages
  const r = isPkg && isDirect ? NODE_R + 2 : NODE_R;
  const size = r * 2;

  // Dev package indicator
  const isDev = data.isDev as boolean | undefined;

  return (
    /* Wrapper sized to just the circle so layout is tight */
    <div
      style={{
        width: size,
        height: size,
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Invisible handles exactly at circle edges */}
      <Handle
        type="target"
        position={Position.Left}
        isConnectable={isConnectable}
        style={{
          width: 0, height: 0,
          background: 'transparent',
          border: 'none',
          left: 0, top: '50%',
          transform: 'translateY(-50%)',
          minWidth: 0, minHeight: 0,
        }}
      />

      {/* The circle itself */}
      <div
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          background: isSelected
            ? `radial-gradient(circle at 35% 35%, ${c.dot}dd, ${c.dot}99)`
            : c.dot,
          border: isSelected
            ? `2px solid ${c.dot}`
            : `1.5px solid ${c.ring}`,
          boxShadow: isSelected
            ? `0 0 0 3px ${c.ring}, 0 0 10px ${c.dot}60`
            : `0 1px 3px rgba(0,0,0,0.15)`,
          transition: 'all 0.18s cubic-bezier(0.4,0,0.2,1)',
          cursor: 'pointer',
          flexShrink: 0,
          position: 'relative',
          zIndex: 1,
          // Dev packages get a dashed border style override
          ...(isDev && !isSelected ? { border: `1.5px dashed ${c.ring}` } : {}),
        }}
      />

      {/* Label rendered below the circle, centered, not part of layout box */}
      <div
        title={fullPath}
        style={{
          position: 'absolute',
          top: size + 3,
          left: '50%',
          transform: 'translateX(-50%)',
          width: LABEL_W,
          textAlign: 'center',
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: 20,
          fontWeight: isSelected ? 700 : 500,
          color: isSelected ? c.label : '#374151',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          lineHeight: 1.3,
          pointerEvents: 'none',
          letterSpacing: '-0.01em',
        }}
      >
        {isCircular ? '⚠ ' : ''}{label}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        isConnectable={isConnectable}
        style={{
          width: 0, height: 0,
          background: 'transparent',
          border: 'none',
          right: 0, top: '50%',
          transform: 'translateY(-50%)',
          minWidth: 0, minHeight: 0,
        }}
      />
    </div>
  );
};
