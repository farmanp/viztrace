# ADR-005: Client-Side Python Execution via Pyodide

## Status

Accepted

## Context

Python is by far the most common language used with VizTrace, representing approximately 70% of all code executions. The current architecture requires:

1. Sending code to the backend
2. Executing in a sandboxed environment
3. Returning trace events to the frontend

This introduces several friction points:

- **Latency**: Network round-trip adds 50-200ms to each execution
- **Backend dependency**: Requires running server infrastructure
- **Scaling costs**: Each Python execution consumes server resources
- **Offline impossibility**: No internet = no execution
- **Educational barriers**: Students in low-connectivity environments can't use the tool

We investigated client-side alternatives:

| Option | Size | Speed | Compatibility |
|--------|------|-------|---------------|
| Pyodide (CPython in WASM) | ~10MB | Near-native | Excellent |
| Brython (Python to JS) | ~500KB | Slower | Limited |
| Skulpt (Python interpreter in JS) | ~1MB | Slower | Limited |
| Transcrypt (Python to JS compiler) | N/A | Fast | Very limited |

## Decision

We will offer **optional Pyodide-based client-side execution** for Python code. Users can choose between:

1. **Server execution** (default): Full CPython with all libraries, sandboxed
2. **Client execution**: Pyodide WASM, works offline, ~10MB download

### Implementation

```typescript
// Lazy load Pyodide only when client-side execution is selected
async function initPyodide() {
  const pyodide = await loadPyodide({
    indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/',
  });

  // Install our tracing module
  await pyodide.loadPackage('micropip');
  await pyodide.runPythonAsync(`
    import micropip
    await micropip.install('/static/viztrace_tracer-1.0.0-py3-none-any.whl')
  `);

  return pyodide;
}

// Execute and trace Python code
async function executeClientSide(code: string): Promise<TraceEvent[]> {
  const pyodide = await getPyodide();

  const result = await pyodide.runPythonAsync(`
    from viztrace_tracer import trace_code
    import json

    events = trace_code(${JSON.stringify(code)})
    json.dumps(events)
  `);

  return JSON.parse(result);
}
```

### Tracer Implementation

We port our existing Python tracer to work in Pyodide:

```python
# viztrace_tracer/tracer.py
import sys
import json

def trace_code(code: str) -> list:
    events = []

    def tracer(frame, event, arg):
        if event in ('line', 'call', 'return'):
            events.append({
                'type': event,
                'line': frame.f_lineno,
                'function': frame.f_code.co_name,
                'locals': serialize_locals(frame.f_locals),
                'value': serialize_value(arg) if event == 'return' else None
            })
        return tracer

    namespace = {'__name__': '__main__'}
    sys.settrace(tracer)
    try:
        exec(compile(code, '<user>', 'exec'), namespace)
    finally:
        sys.settrace(None)

    return events
```

### User Experience

```
┌─────────────────────────────────────────────────────────────┐
│  Execution Mode: ○ Server (default)  ● Browser (offline)   │
│                                                             │
│  ℹ️ Browser mode downloads ~10MB on first use but works    │
│    offline. Some libraries may not be available.           │
└─────────────────────────────────────────────────────────────┘
```

## Consequences

### Positive

- **Offline support**: Students can use VizTrace without internet after initial download. Perfect for classrooms with unreliable connectivity.

- **Zero latency**: Execution starts immediately without network round-trip. Enables true real-time stepping through code.

- **Reduced server costs**: Client-side execution offloads work from our servers. At 70% Python usage, this significantly reduces infrastructure costs.

- **Privacy**: Code never leaves the user's browser in client mode. Important for users working with sensitive algorithms or proprietary code.

- **Same trace format**: Pyodide execution produces identical TraceEvent format, so all visualizations work unchanged.

- **Educational demo**: Users can try VizTrace immediately without any account or backend connection.

### Negative

- **Large download**: ~10MB initial download for Pyodide. Mitigated by lazy loading and browser caching.

- **Limited library support**: Not all Python packages work in Pyodide. NumPy and many scientific libraries do, but packages with C extensions may not.

- **Cold start latency**: First execution takes 2-5 seconds to initialize Pyodide. Subsequent executions are fast.

- **Memory constraints**: Browser memory limits apply. Very large data structures may cause issues.

- **WASM limitations**: Some Python features (multiprocessing, filesystem) don't work identically in WASM.

- **Two code paths**: We must maintain and test both server and client execution paths.

### Neutral

- **Progressive enhancement**: Server mode remains default and fully featured. Client mode is opt-in.

- **Caching**: Pyodide and packages are cached in IndexedDB for fast subsequent loads.

- **Feature detection**: We detect Pyodide limitations and show warnings for unsupported operations.

## Compatibility Matrix

| Feature | Server | Pyodide |
|---------|--------|---------|
| Basic execution | Yes | Yes |
| sys.settrace | Yes | Yes |
| Standard library | Full | Most |
| NumPy/SciPy | Yes | Yes |
| File I/O | Sandboxed | Virtual FS |
| Network | No | No |
| Multiprocessing | No | No |
| C extensions | Yes | Limited |
| Execution time limit | 10s | Browser-controlled |

## Related Decisions

- [ADR-001: Polyglot Architecture](001-polyglot-architecture.md)
- [ADR-002: Standardized Trace Event Format](002-trace-event-format.md)
- [ADR-004: Client-Side Parsing with Tree-sitter WASM](004-client-side-parsing.md)
