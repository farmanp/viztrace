import { useMemo } from 'react';

interface ArrayViewProps {
  data: unknown[];
  variableName: string;
  // Index variables to highlight (e.g., i, j, left, right)
  activeIndices: { name: string; value: number; color: string }[];
  previousData?: unknown[];
}

// Common index variable names and their colors
const INDEX_COLORS: Record<string, string> = {
  i: '#3b82f6',      // blue
  j: '#f59e0b',      // amber
  left: '#22c55e',   // green
  right: '#ef4444',  // red
  l: '#22c55e',      // green
  r: '#ef4444',      // red
  start: '#22c55e',  // green
  end: '#ef4444',    // red
  slow: '#8b5cf6',   // purple
  fast: '#ec4899',   // pink
  mid: '#06b6d4',    // cyan
  k: '#f97316',      // orange
  idx: '#3b82f6',    // blue
  index: '#3b82f6',  // blue
};

function formatValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return '-';
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'object') {
    if (Array.isArray(value)) return '[...]';
    return '{...}';
  }
  return String(value);
}

export default function ArrayView({ data, variableName, activeIndices, previousData }: ArrayViewProps) {
  // Determine which indices changed
  const changedIndices = useMemo(() => {
    if (!previousData) return new Set<number>();
    const changed = new Set<number>();
    for (let i = 0; i < Math.max(data.length, previousData.length); i++) {
      if (JSON.stringify(data[i]) !== JSON.stringify(previousData[i])) {
        changed.add(i);
      }
    }
    return changed;
  }, [data, previousData]);

  // Build a map of index -> pointer info for quick lookup
  const pointerMap = useMemo(() => {
    const map = new Map<number, { name: string; color: string }[]>();
    for (const { name, value, color } of activeIndices) {
      if (value >= 0 && value < data.length) {
        if (!map.has(value)) map.set(value, []);
        map.get(value)!.push({ name, color });
      }
    }
    return map;
  }, [activeIndices, data.length]);

  if (data.length === 0) {
    return (
      <div className="array-view">
        <div className="array-header">
          <span className="array-name">{variableName}</span>
          <span className="array-size">empty</span>
        </div>
        <div className="array-empty">[ ]</div>
      </div>
    );
  }

  const maxDisplay = 50;
  const displayData = data.slice(0, maxDisplay);
  const isTruncated = data.length > maxDisplay;

  return (
    <div className="array-view">
      <div className="array-header">
        <span className="array-name">{variableName}</span>
        <span className="array-size">{data.length} elements</span>
      </div>

      {/* Pointer labels above */}
      <div className="array-pointers">
        {displayData.map((_, idx) => {
          const pointers = pointerMap.get(idx);
          return (
            <div key={idx} className="pointer-slot">
              {pointers?.map(({ name, color }) => (
                <span
                  key={name}
                  className="pointer-label"
                  style={{ backgroundColor: color }}
                >
                  {name}
                </span>
              ))}
            </div>
          );
        })}
      </div>

      {/* Array elements */}
      <div className="array-elements">
        {displayData.map((value, idx) => {
          const pointers = pointerMap.get(idx);
          const isActive = pointers && pointers.length > 0;
          const isChanged = changedIndices.has(idx);
          const borderColor = isActive ? pointers![0].color : undefined;

          return (
            <div
              key={idx}
              className={`array-element ${isActive ? 'active' : ''} ${isChanged ? 'changed' : ''}`}
              style={isActive ? { borderColor, boxShadow: `0 0 8px ${borderColor}40` } : undefined}
            >
              <span className="element-value">{formatValue(value)}</span>
            </div>
          );
        })}
        {isTruncated && (
          <div className="array-element truncated">...</div>
        )}
      </div>

      {/* Index labels below */}
      <div className="array-indices">
        {displayData.map((_, idx) => (
          <div key={idx} className="index-label">{idx}</div>
        ))}
        {isTruncated && <div className="index-label">...</div>}
      </div>

      {/* Legend for active pointers */}
      {activeIndices.length > 0 && (
        <div className="array-legend">
          {activeIndices.map(({ name, value, color }) => (
            <span key={name} className="legend-item">
              <span className="legend-color" style={{ backgroundColor: color }} />
              {name} = {value}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Helper to extract index variables from locals
export function extractIndexVariables(
  locals: Record<string, unknown>
): { name: string; value: number; color: string }[] {
  const indices: { name: string; value: number; color: string }[] = [];

  for (const [name, value] of Object.entries(locals)) {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
      const color = INDEX_COLORS[name] || '#888888';
      // Only include common index variable names
      if (name in INDEX_COLORS || name.length <= 3) {
        indices.push({ name, value, color });
      }
    }
  }

  return indices;
}
