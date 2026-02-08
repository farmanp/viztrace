# Data Structure Visualizer & Code Review Tool

## Project Overview

This project is a comprehensive tool for visualizing code execution and structure, primarily focused on Python. It provides interactive visualizations for Abstract Syntax Trees (AST), Call Graphs, and runtime data structures (Arrays, HashMaps). Additionally, it includes a module for repository code review, enabling analysis of git repositories and identifying changed symbols between commits.

## Building and Running

### Frontend (React + Vite)

The frontend is built with React, Vite, and TypeScript.

```bash
# Install dependencies
npm install

# Start development server
npm run dev
# Server will start at http://localhost:5173

# Build for production
npm run build

# Type check
npx tsc --noEmit
```

### Backend (FastAPI)

The backend is a FastAPI application handling code analysis, safe execution, and git operations.

```bash
cd backend

# Create and activate virtual environment
python3 -m venv venv
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Start API server
uvicorn main:app --reload --port 8000
```

### JavaScript/TypeScript Analysis Service (Optional)

For analyzing JS/TS code, a separate Node.js service is used.

```bash
cd backend/js_service
npm install
npm start
```

## Architecture

### Frontend (`src/`)

-   **Framework**: React + Vite + TypeScript.
-   **State Management**: `App.tsx` uses a single `useReducer` to manage `AppState` (source code, graph data, trace events, playback state).
-   **Visualization**:
    -   `GraphView.tsx`: Uses `cytoscape.js` for AST and Call Graph visualization.
    -   `TraceTable.tsx`: Displays execution steps, variables, and values.
    -   `HashMapView.tsx` & `ArrayView.tsx`: Specialized visualizers for specific data structures.
-   **API Layer**: `api.ts` handles communication with the backend. `types.ts` defines interfaces that strictly match backend Pydantic models.

### Backend (`backend/`)

-   **Framework**: FastAPI.
-   **Core Modules**:
    -   `main.py`: API endpoints for analysis (`/analyze`), execution (`/run`), formatting (`/format`), and repo operations (`/repo/*`).
    -   `analysis/`: Contains logic for generating AST graphs (`ast_graph.py`), call graphs (`call_graph.py`), and complexity analysis (`complexity.py`).
    -   `runtime/`: `safe_runner.py` executes user code in a sandboxed subprocess using `sys.settrace` to capture runtime events.
    -   `repo/`: `git_ops.py` handles git operations, including worktree management for diffing and symbol analysis.
    -   `js_service/`: Node.js microservice for parsing JS/TS code (since Python cannot natively parse JS).

## Key Features

1.  **Code Analysis**: Generates AST and Call Graphs to visualize code structure. Estimates time/space complexity.
2.  **Runtime Visualization**:
    -   **Trace**: Step-through execution with variable state at each line.
    -   **Data Structures**: Specialized views for Arrays (with index pointer detection) and HashMaps.
3.  **Repository Review**:
    -   Opens git repositories.
    -   Creates temporary worktrees to compare base and head references.
    -   Identifies changed symbols (functions, classes) to focus review efforts.

## Development Conventions

-   **Type Safety**: Ensure `src/types.ts` in the frontend stays synchronized with Pydantic models in `backend/main.py`.
-   **Sandboxing**: User code execution is sandboxed in `runtime/safe_runner.py` with timeouts and restricted builtins to prevent infinite loops or malicious actions.
-   **Git Worktrees**: The repo review feature uses git worktrees to efficiently handle multiple versions of the code simultaneously without cloning the entire repo multiple times.
