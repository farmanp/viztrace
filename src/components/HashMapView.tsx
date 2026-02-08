import { useMemo } from 'react';

interface HashMapViewProps {
  data: Record<string, unknown> | null;
  variableName: string;
  previousData?: Record<string, unknown> | null;
}

const NUM_BUCKETS = 8;

function hashKey(key: string): number {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    const char = key.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return Math.abs(hash) % NUM_BUCKETS;
}

function formatValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      if (value.length > 3) {
        return `[${value.slice(0, 3).map(formatValue).join(', ')}, ...]`;
      }
      return `[${value.map(formatValue).join(', ')}]`;
    }
    return '{...}';
  }
  return String(value);
}

export default function HashMapView({ data, variableName, previousData }: HashMapViewProps) {
  const buckets = useMemo(() => {
    const result: { key: string; value: unknown; isNew: boolean }[][] =
      Array.from({ length: NUM_BUCKETS }, () => []);

    if (!data) return result;

    const prevKeys = new Set(previousData ? Object.keys(previousData) : []);

    Object.entries(data).forEach(([key, value]) => {
      const bucketIndex = hashKey(key);
      const isNew = !prevKeys.has(key);
      result[bucketIndex].push({ key, value, isNew });
    });

    return result;
  }, [data, previousData]);

  const totalEntries = data ? Object.keys(data).length : 0;

  if (!data) {
    return (
      <div className="hashmap-view">
        <div className="hashmap-empty">No dict data</div>
      </div>
    );
  }

  return (
    <div className="hashmap-view">
      <div className="hashmap-header">
        <span className="hashmap-name">{variableName}</span>
        <span className="hashmap-size">{totalEntries} entries</span>
      </div>
      <div className="hashmap-buckets">
        {buckets.map((entries, index) => (
          <div
            key={index}
            className={`bucket ${entries.length > 0 ? 'has-entries' : ''}`}
          >
            <div className="bucket-index">{index}</div>
            <div className="bucket-content">
              {entries.length === 0 ? (
                <span className="bucket-empty">-</span>
              ) : (
                entries.map(({ key, value, isNew }) => (
                  <div
                    key={key}
                    className={`bucket-entry ${isNew ? 'new' : ''}`}
                  >
                    <span className="entry-key">{key}</span>
                    <span className="entry-arrow">:</span>
                    <span className="entry-value">{formatValue(value)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
      {totalEntries > 50 && (
        <div className="hashmap-truncated">Showing first 50 entries...</div>
      )}
    </div>
  );
}
