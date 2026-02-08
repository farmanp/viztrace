import { useEffect, useRef, useMemo, useState } from 'react';
import type { TraceEvent } from '../types';

interface TraceTableProps {
  events: TraceEvent[];
  currentEventIndex: number;
  onRowClick: (index: number) => void;
}

const INITIAL_ROWS = 100;
const LOAD_MORE_COUNT = 100;

function formatValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return '-';
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      if (value.length > 5) {
        return `[${value.slice(0, 5).map(formatValue).join(', ')}, ...]`;
      }
      return `[${value.map(formatValue).join(', ')}]`;
    }
    // Dict/object
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    if (entries.length > 3) {
      const shown = entries.slice(0, 3).map(([k, v]) => `${k}: ${formatValue(v)}`).join(', ');
      return `{${shown}, ...}`;
    }
    return `{${entries.map(([k, v]) => `${k}: ${formatValue(v)}`).join(', ')}}`;
  }
  return String(value);
}

function detectAction(event: TraceEvent, prevEvent: TraceEvent | null): string {
  if (event.type === 'call') {
    return `Call ${event.function}()`;
  }
  if (event.type === 'return') {
    return `Return ${event.value || ''}`;
  }

  const locals = event.locals || {};
  const prevLocals = prevEvent?.locals || {};

  // Check for dict changes (like "seen" in Two Sum)
  for (const [name, value] of Object.entries(locals)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const prevValue = prevLocals[name] as Record<string, unknown> | undefined;
      const currentKeys = Object.keys(value);
      const prevKeys = prevValue ? Object.keys(prevValue) : [];

      if (currentKeys.length > prevKeys.length) {
        // Something was added
        const newKey = currentKeys.find(k => !prevKeys.includes(k));
        if (newKey) {
          return `Add ${name}[${newKey}] = ${formatValue((value as Record<string, unknown>)[newKey])}`;
        }
      }
    }
  }

  // Check for variable changes
  for (const [name, value] of Object.entries(locals)) {
    if (name.startsWith('_')) continue;
    const prevValue = prevLocals[name];
    if (prevValue === undefined && value !== undefined) {
      if (typeof value !== 'object') {
        return `Set ${name} = ${formatValue(value)}`;
      }
    }
  }

  // Check for lookups (complement in seen)
  if ('complement' in locals && 'seen' in locals) {
    const seen = locals.seen as Record<string, unknown>;
    const complement = locals.complement;
    if (complement !== undefined && String(complement) in seen) {
      return `Found! ${complement} in seen`;
    }
  }

  return `Line ${event.line}`;
}

export default function TraceTable({ events, currentEventIndex, onRowClick }: TraceTableProps) {
  const tableRef = useRef<HTMLDivElement>(null);
  const currentRowRef = useRef<HTMLTableRowElement>(null);
  const [visibleCount, setVisibleCount] = useState(INITIAL_ROWS);

  // Auto-expand if current step is beyond visible range
  useEffect(() => {
    if (currentEventIndex >= visibleCount) {
      setVisibleCount(Math.min(currentEventIndex + LOAD_MORE_COUNT, events.length));
    }
  }, [currentEventIndex, visibleCount, events.length]);

  // Reset visible count when events change (new analysis)
  useEffect(() => {
    setVisibleCount(INITIAL_ROWS);
  }, [events]);

  // Auto-scroll to current row
  useEffect(() => {
    if (currentRowRef.current && tableRef.current) {
      currentRowRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [currentEventIndex]);

  // Detect columns from all events
  const columns = useMemo(() => {
    const allKeys = new Set<string>();

    for (const event of events) {
      if (event.locals) {
        for (const key of Object.keys(event.locals)) {
          if (!key.startsWith('_')) {
            allKeys.add(key);
          }
        }
      }
    }

    // Sort columns: primitives first, then objects
    const cols = Array.from(allKeys);
    cols.sort((a, b) => {
      // Find first occurrence of each to determine type
      for (const event of events) {
        const aVal = event.locals?.[a];
        const bVal = event.locals?.[b];
        const aIsObj = typeof aVal === 'object' && aVal !== null;
        const bIsObj = typeof bVal === 'object' && bVal !== null;
        if (aIsObj !== bIsObj) {
          return aIsObj ? 1 : -1;
        }
        break;
      }
      return a.localeCompare(b);
    });

    return cols;
  }, [events]);

  // Build rows with action detection
  const rows = useMemo(() => {
    return events.map((event, index) => ({
      event,
      index,
      action: detectAction(event, index > 0 ? events[index - 1] : null),
    }));
  }, [events]);

  if (events.length === 0) {
    return (
      <div className="trace-table-empty">
        <p>Click <strong>Analyze</strong> to run your code</p>
        <p className="trace-hint">Execution steps will be shown here in a table format.</p>
      </div>
    );
  }

  const visibleRows = rows.slice(0, visibleCount);
  const hasMore = visibleCount < events.length;
  const remainingCount = events.length - visibleCount;

  const handleLoadMore = () => {
    setVisibleCount(Math.min(visibleCount + LOAD_MORE_COUNT, events.length));
  };

  return (
    <div className="trace-table-container" ref={tableRef}>
      {events.length > INITIAL_ROWS && (
        <div className="trace-table-info">
          Showing {Math.min(visibleCount, events.length)} of {events.length} steps
        </div>
      )}
      <table className="trace-table">
        <thead>
          <tr>
            <th className="col-step">Step</th>
            <th className="col-line">Line</th>
            {columns.map(col => (
              <th key={col} className="col-var">{col}</th>
            ))}
            <th className="col-action">Action</th>
          </tr>
        </thead>
        <tbody>
          {visibleRows.map(({ event, index, action }) => (
            <tr
              key={index}
              ref={index === currentEventIndex ? currentRowRef : null}
              className={`trace-row ${index === currentEventIndex ? 'active' : ''} ${event.type}`}
              onClick={() => onRowClick(index)}
            >
              <td className="col-step">{index + 1}</td>
              <td className="col-line">{event.line}</td>
              {columns.map(col => (
                <td key={col} className="col-var">
                  {event.locals?.[col] !== undefined
                    ? formatValue(event.locals[col])
                    : <span className="empty-cell">-</span>
                  }
                </td>
              ))}
              <td className="col-action">
                <span className={`action-badge ${action.startsWith('Found') ? 'found' : ''}`}>
                  {action}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {hasMore && (
        <div className="trace-load-more">
          <button onClick={handleLoadMore} className="load-more-btn">
            Load {Math.min(LOAD_MORE_COUNT, remainingCount)} more
            <span className="remaining-count">({remainingCount} remaining)</span>
          </button>
        </div>
      )}
    </div>
  );
}
