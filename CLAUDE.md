# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**VizTrace** - a polyglot code execution visualizer supporting 7 languages (Python, JavaScript, TypeScript, Go, Java, Rust, C++). Features include AST visualization, call graphs, complexity analysis, and step-through execution with data structure visualization (HashMap, Array).

## Commands

### Frontend (React + Vite)
```bash
npm run dev      # Start dev server at localhost:5173
npm run build    # TypeScript check + production build
npx tsc --noEmit # Type check only
```

### Backend (FastAPI)
```bash
cd backend
python3 -m venv venv && source venv/bin/activate  # First time setup
pip install -r requirements.txt
uvicorn main:app --reload --port 8000             # Start API server
```

### Verify Python syntax
```bash
cd backend && python3 -m py_compile main.py analysis/*.py runtime/*.py
```

## Architecture

### Frontend (`src/`)
- **App.tsx**: Main component with `useReducer` for state management. Handles 5 visualization modes: AST, Call Graph, HashMap, Trace, Array.
- **api.ts**: Fetch wrapper for `/analyze`, `/run`, and `/format` endpoints
- **types.ts**: TypeScript interfaces matching backend Pydantic models
- **components/**:
  - `CodeEditor.tsx`: Monaco editor with line highlighting
  - `GraphView.tsx`: Cytoscape.js for AST (dagre) and call graph (cose) layouts
  - `Controls.tsx`: Playback controls (analyze, format, play/pause, step forward/back, speed)
  - `HashMapView.tsx`: Bucket-based dict visualization with hash distribution
  - `ArrayView.tsx`: Array visualization with index pointers (i, j, left, right, etc.)
  - `TraceTable.tsx`: Step-by-step execution table with variable columns and action detection
  - `ConsolePanel.tsx`: stdout/stderr display

### Backend (`backend/`)
- **main.py**: FastAPI app with endpoints:
  - `POST /analyze` → AST nodes/edges, call graph, complexity
  - `POST /run` → Execute with tracing, return events with `locals` at each step
  - `POST /format` → Normalize code indentation
- **analysis/**:
  - `ast_graph.py`: Python AST to graph via `ast.NodeVisitor`
  - `call_graph.py`: Function relationships, recursion detection
  - `complexity.py`: Heuristic O(n) analysis
- **runtime/**:
  - `safe_runner.py`: Sandboxed execution with `sys.settrace`. Captures `locals` at each line/call/return event. 2s timeout, restricted builtins.

## Data Flow

1. User writes Python code in Monaco editor
2. Click "Analyze" → `POST /analyze` + `POST /run`
3. Events include `locals` dict at each step (variables serialized to JSON)
4. Playback steps through events, updating:
   - Line highlighting in editor
   - Active node in graph
   - HashMap/Array visualizations with current variable state
5. "Final State" mode shows last known state of all variables across all scopes

## Key Patterns

- **State**: Single `useReducer` in App.tsx with `AppState` and `AppAction` types
- **Variable capture**: Backend `serialize_locals()` converts frame locals to JSON at each trace event
- **Final state tracking**: Frontend scans all events to find final values (handles scope changes)
- **Index detection**: ArrayView auto-detects common loop variables (i, j, left, right, etc.) for highlighting
- **Pagination**: TraceTable caps at 100 rows with "Load more" for performance
- **Security**: User code runs in subprocess with whitelisted builtins only
