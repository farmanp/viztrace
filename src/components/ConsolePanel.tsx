import React, { useEffect, useRef } from 'react';

interface ConsolePanelProps {
  stdout: string;
  stderr: string;
  onClear: () => void;
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    background: '#141414',
    border: '1px solid #222',
    borderRadius: '10px',
    padding: '14px',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '10px',
  },
  title: {
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.08em',
    color: '#555',
  },
  clearButton: {
    background: 'transparent',
    border: '1px solid #333',
    borderRadius: '4px',
    padding: '4px 8px',
    color: '#888',
    cursor: 'pointer',
    fontSize: '10px',
    transition: 'all 0.15s',
  },
  outputArea: {
    background: '#0d0d0d',
    border: '1px solid #222',
    borderRadius: '6px',
    padding: '12px',
    maxHeight: '200px',
    overflowY: 'auto',
    fontFamily: '"SF Mono", "Fira Code", monospace',
    fontSize: '12px',
    lineHeight: 1.6,
  },
  stdout: {
    color: '#a3a3a3',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    margin: 0,
  },
  stderr: {
    color: '#f87171',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    margin: 0,
  },
  placeholder: {
    color: '#444',
    fontStyle: 'italic',
  },
};

export function ConsolePanel({ stdout, stderr, onClear }: ConsolePanelProps) {
  const outputRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when output changes
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [stdout, stderr]);

  const hasOutput = stdout.length > 0 || stderr.length > 0;

  return (
    <div style={styles.panel}>
      <div style={styles.header}>
        <span style={styles.title}>Console</span>
        <button
          style={styles.clearButton}
          onClick={onClear}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = '#555';
            e.currentTarget.style.color = '#ccc';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = '#333';
            e.currentTarget.style.color = '#888';
          }}
        >
          Clear
        </button>
      </div>
      <div ref={outputRef} style={styles.outputArea}>
        {hasOutput ? (
          <>
            {stdout && <pre style={styles.stdout}>{stdout}</pre>}
            {stderr && <pre style={styles.stderr}>{stderr}</pre>}
          </>
        ) : (
          <span style={styles.placeholder}>No output</span>
        )}
      </div>
    </div>
  );
}

export default ConsolePanel;
