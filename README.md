# VizTrace

**Polyglot Code Execution Visualizer** - Watch your code come alive with step-by-step execution tracing, AST visualization, and data structure inspection.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## What is VizTrace?

VizTrace is an interactive tool that helps developers understand code execution by visualizing:

- **Step-through Execution** - Watch variables change line by line
- **AST Visualization** - See your code's abstract syntax tree
- **Call Graphs** - Understand function relationships and recursion
- **Data Structures** - Visualize arrays, hashmaps, and their operations
- **Complexity Analysis** - Get heuristic O(n) complexity estimates

### Supported Languages

| Language | Parsing | Execution | Tracing |
|----------|---------|-----------|---------|
| Python | Tree-sitter WASM | Backend + Pyodide | sys.settrace |
| JavaScript | Tree-sitter WASM | Node.js VM | Babel AST |
| TypeScript | Tree-sitter WASM | esbuild + Node.js | Babel AST |
| Go | Tree-sitter WASM | go build | go/ast |
| Java | Tree-sitter WASM | javac | JavaParser |
| Rust | Tree-sitter WASM | cargo | syn crate |
| C++ | Tree-sitter WASM | g++ + GDB | GDB/MI |

## Quick Start

### Prerequisites

- Node.js 18+
- Python 3.10+
- Docker (optional, for compiled languages)

### Development Setup

```bash
# Clone the repository
git clone https://github.com/yourusername/viztrace.git
cd viztrace

# Install frontend dependencies
npm install

# Set up Python backend
cd backend
python3 -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
cd ..

# Start development servers (two terminals)
npm run dev          # Terminal 1: Frontend at http://localhost:5173
cd backend && uvicorn main:app --reload --port 8000  # Terminal 2: Backend
```

### Using Docker (Full Stack)

```bash
docker-compose up --build
```

This starts all services including compiled language support (Go, Java, Rust, C++).

## Usage

1. **Select a language** from the dropdown
2. **Write or paste code** in the editor
3. **Click "Analyze"** to parse and execute
4. **Use playback controls** to step through execution
5. **Switch views** between AST, Call Graph, Trace Table, and Data Structures

### Example: Visualizing a Sorting Algorithm

```python
def bubble_sort(arr):
    n = len(arr)
    for i in range(n):
        for j in range(0, n - i - 1):
            if arr[j] > arr[j + 1]:
                arr[j], arr[j + 1] = arr[j + 1], arr[j]
    return arr

result = bubble_sort([64, 34, 25, 12, 22, 11, 90])
print(result)
```

VizTrace will show:
- Each iteration with `i`, `j`, and `arr` values
- Array visualization with index pointers
- The swap operations highlighted

## Documentation

- [Getting Started](docs/getting-started.md) - Detailed setup guide
- [Architecture](docs/architecture.md) - System design and components
- [Language Services](docs/language-services.md) - How each language tracer works
- [API Reference](docs/api-reference.md) - Backend API documentation
- [Deployment](docs/deployment.md) - Production deployment guide
- [Troubleshooting](docs/troubleshooting.md) - Common issues and solutions

## Contributing

We welcome contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

### Development Commands

```bash
npm run dev          # Start Vite dev server
npm run build        # TypeScript check + production build
npx tsc --noEmit     # Type check only

# Backend
cd backend
uvicorn main:app --reload --port 8000
python3 -m py_compile main.py  # Syntax check
```

## Project Structure

```
viztrace/
├── src/                    # React frontend
│   ├── components/         # UI components
│   │   ├── CodeEditor.tsx      # Monaco editor with line highlighting
│   │   ├── GraphView.tsx       # Cytoscape.js graph visualization
│   │   ├── Controls.tsx        # Playback controls
│   │   ├── TraceTable.tsx      # Step-by-step execution table
│   │   ├── HashMapView.tsx     # Dictionary/map visualization
│   │   ├── ArrayView.tsx       # Array visualization with pointers
│   │   ├── ConsolePanel.tsx    # stdout/stderr display
│   │   ├── RepoReviewMode.tsx  # Git repository analysis mode
│   │   └── HelpModal.tsx       # Keyboard shortcuts help
│   ├── parsers/            # Tree-sitter integration
│   ├── runtimes/           # Client-side execution (Pyodide)
│   └── utils/              # Shared utilities
├── backend/                # FastAPI backend
│   ├── analysis/           # AST, call graph, complexity
│   ├── runtime/            # Python sandboxed execution
│   ├── repo/               # Git operations for repo review
│   ├── js_service/         # JavaScript/TypeScript execution
│   ├── go_service/         # Go execution
│   ├── java_service/       # Java execution
│   ├── rust_service/       # Rust execution
│   └── cpp_service/        # C++ execution (GDB/MI)
├── docs/                   # Documentation
├── scripts/                # Build and setup scripts
└── docker-compose.yml      # Full stack deployment
```

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

- [Tree-sitter](https://tree-sitter.github.io/) for parsing
- [Monaco Editor](https://microsoft.github.io/monaco-editor/) for the code editor
- [Cytoscape.js](https://js.cytoscape.org/) for graph visualization
- [Pyodide](https://pyodide.org/) for client-side Python
