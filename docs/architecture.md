# VizTrace Architecture

This document describes the system architecture, data flow, and key design decisions.

## System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         Browser                                  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │ Monaco Editor │  │ Cytoscape.js │  │ React Components     │  │
│  │ (Code Input)  │  │ (Graphs)     │  │ (Trace, Array, Hash) │  │
│  └──────────────┘  └──────────────┘  └──────────────────────┘  │
│           │                                     ▲                │
│           ▼                                     │                │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                    React App (App.tsx)                    │   │
│  │  useReducer State: source, events, nodes, edges, step    │   │
│  └──────────────────────────────────────────────────────────┘   │
│           │                                     ▲                │
│           ▼                                     │                │
│  ┌─────────────────┐              ┌─────────────────────────┐   │
│  │ Tree-sitter WASM │              │ Pyodide WASM (optional) │   │
│  │ (Client Parsing) │              │ (Client Python Exec)    │   │
│  └─────────────────┘              └─────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼ HTTP (fetch)
┌─────────────────────────────────────────────────────────────────┐
│                    FastAPI Backend (Python)                      │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │ /analyze     │  │ /run         │  │ /run-{lang}          │  │
│  │ AST + Graph  │  │ Python Exec  │  │ Language Services    │  │
│  └──────────────┘  └──────────────┘  └──────────────────────┘  │
│                              │                                   │
│                              ▼                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                   Language Services                       │   │
│  │  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐        │   │
│  │  │ Node.js │ │ Go      │ │ Java    │ │ Rust    │ │ C++ │ │   │
│  │  │ :3001   │ │ :3003   │ │ :3002   │ │ :3004   │ │:3005│ │   │
│  │  └─────────┘ └─────────┘ └─────────┘ └─────────┘        │   │
│  └──────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## Core Components

### Frontend (React + TypeScript)

#### App.tsx - State Management

Uses `useReducer` for centralized state:

```typescript
interface AppState {
  source: string;           // Code in editor
  language: Language;       // Selected language
  nodes: GraphNode[];       // AST/Call graph nodes
  edges: GraphEdge[];       // Graph edges
  events: TraceEvent[];     // Execution trace
  step: number;             // Current playback position
  mode: 'ast' | 'callgraph' | 'trace' | 'array' | 'hashmap';
  // ...
}
```

#### Components

| Component | Purpose |
|-----------|---------|
| `CodeEditor.tsx` | Monaco editor with line highlighting |
| `GraphView.tsx` | Cytoscape.js for AST (dagre) and call graph (cose) |
| `TraceTable.tsx` | Step-by-step execution table |
| `ArrayView.tsx` | Array visualization with index pointers |
| `HashMapView.tsx` | Bucket-based dictionary visualization |
| `Controls.tsx` | Playback controls (play, step, speed) |
| `ConsolePanel.tsx` | stdout/stderr display |

#### Tree-sitter Integration

Client-side parsing using WASM:

```typescript
// src/parsers/parser.ts
import Parser from 'web-tree-sitter';

export async function parse(code: string, language: Language) {
  await Parser.init();
  const parser = new Parser();
  const lang = await Parser.Language.load(`/grammars/tree-sitter-${language}.wasm`);
  parser.setLanguage(lang);
  return parser.parse(code);
}
```

### Backend (FastAPI + Python)

#### Endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/analyze` | POST | Parse code, return AST nodes/edges, call graph, complexity |
| `/run` | POST | Execute Python with tracing |
| `/format` | POST | Normalize code indentation |
| `/run-js` | POST | Execute JavaScript |
| `/run-ts` | POST | Execute TypeScript |
| `/run-go` | POST | Execute Go |
| `/run-java` | POST | Execute Java |
| `/run-rust` | POST | Execute Rust |
| `/run-cpp` | POST | Execute C++ |

#### Analysis Modules

**ast_graph.py** - AST to graph conversion:
```python
class ASTGraphBuilder(ast.NodeVisitor):
    def visit_FunctionDef(self, node):
        self.add_node(node, 'function')
        self.generic_visit(node)
```

**call_graph.py** - Function call analysis:
```python
class CallGraphBuilder(ast.NodeVisitor):
    def visit_Call(self, node):
        caller = self.current_function
        callee = self.get_callee_name(node)
        self.add_edge(caller, callee)
```

**complexity.py** - O(n) estimation:
```python
def analyze_complexity(code: str) -> dict:
    # Count nested loops, recursion depth
    # Return heuristic complexity
```

#### Runtime Execution

**safe_runner.py** - Sandboxed Python execution:

```python
def run_with_trace(code: str, timeout: int = 2000):
    # 1. Compile code
    # 2. Set up restricted globals (no file I/O, network)
    # 3. Install sys.settrace() hook
    # 4. Execute in subprocess with timeout
    # 5. Capture stdout, stderr, trace events
```

## Data Flow

### 1. Code Input → Parsing

```
User types code
    ↓
CodeEditor (Monaco) → onChange
    ↓
App.tsx dispatch({ type: 'SET_SOURCE', code })
    ↓
Tree-sitter WASM parse (client-side, immediate)
    ↓
Syntax highlighting updates
```

### 2. Analyze Button → Execution

```
Click "Analyze"
    ↓
POST /analyze { code }
    ↓
Backend: AST → nodes/edges, call graph, complexity
    ↓
POST /run or /run-{lang} { code }
    ↓
Backend: Execute with tracing
    ↓
Response: { stdout, stderr, events, terminated, reason }
    ↓
App.tsx dispatch({ type: 'SET_RESULTS', ... })
    ↓
UI updates: Graph, TraceTable, Console
```

### 3. Playback → Visualization

```
User clicks "Step Forward" or auto-play
    ↓
dispatch({ type: 'SET_STEP', step: step + 1 })
    ↓
Current event = events[step]
    ↓
Update: line highlight, active graph node
    ↓
Extract locals from event
    ↓
Update: ArrayView, HashMapView with current state
```

## TraceEvent Format

All language services produce the same format:

```typescript
interface TraceEvent {
  type: 'line' | 'call' | 'return';
  line: number;                    // Source line number
  function?: string;               // Function name (for call/return)
  locals?: Record<string, any>;    // Variable state at this step
  value?: string;                  // Return value (for return events)
}
```

### Event Types

| Type | When | Data |
|------|------|------|
| `line` | Each line executed | `locals` with current variable values |
| `call` | Function entry | `function` name, `locals` with parameters |
| `return` | Function exit | `function` name, `value` returned |

### Variable Serialization

Each language handles serialization differently:

| Language | Method | Challenges |
|----------|--------|------------|
| Python | `repr()` + JSON | Circular references, large objects |
| JavaScript | Custom serializer | Symbols, undefined, functions |
| Go | Reflection | Static typing, interfaces |
| Java | Reflection | Primitives vs objects |
| Rust | Debug trait | Ownership, borrowing |
| C++ | GDB print | Complex types, pointers |

## Security Model

### Sandboxing

Each language service implements isolation:

| Language | Isolation Method |
|----------|------------------|
| Python | Restricted builtins, subprocess, timeout |
| JavaScript | Node.js VM sandbox, no require |
| Go | Isolated temp directory, no network |
| Java | SecurityManager, memory limit |
| Rust | Isolated cargo project |
| C++ | Docker container, ptrace |

### Limits

| Limit | Value | Purpose |
|-------|-------|---------|
| Timeout | 2-30s | Prevent infinite loops |
| Memory | 128-512MB | Prevent memory exhaustion |
| Events | 10,000 max | Prevent trace explosion |
| Output | 10KB | Prevent output flooding |

## Deployment Architecture

### Development

```
localhost:5173 (Vite) → localhost:8000 (FastAPI)
                              ↓
                    Language services on various ports
```

### Production (Docker)

```
nginx:80 (static frontend)
    ↓
    /api/* → backend:8000
                 ↓
         Internal Docker network
         ├── js-service:3001
         ├── java-runner:3002
         ├── go-runner:3003
         ├── rust-runner:3004
         └── cpp-runner:3005
```

## Extension Points

### Adding a New Language

1. Create `backend/<lang>_service/`
2. Implement tracer producing TraceEvent format
3. Add endpoint in `main.py`
4. Add API function in `api.ts`
5. Update `languageConfig.ts`
6. Add case in `App.tsx`

### Adding a New Visualization

1. Create component in `src/components/`
2. Add mode to `AppState`
3. Add tab in mode selector
4. Extract relevant data from `events[step].locals`

### Adding Analysis Features

1. Add module in `backend/analysis/`
2. Call from `/analyze` endpoint
3. Add to response type
4. Display in frontend
