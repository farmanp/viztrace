# Getting Started with VizTrace

This guide walks you through setting up VizTrace for development and basic usage.

## Prerequisites

### Required

- **Node.js 18+** - [Download](https://nodejs.org/)
- **Python 3.10+** - [Download](https://python.org/)

### Optional (for compiled languages)

- **Docker** - Required for Go, Java, Rust, C++ execution
- **Go 1.21+** - For Go execution without Docker
- **JDK 11+** - For Java execution without Docker
- **Rust toolchain** - For Rust execution without Docker
- **g++ and gdb** - For C++ execution without Docker

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/yourusername/viztrace.git
cd viztrace
```

### 2. Install Frontend Dependencies

```bash
npm install
```

### 3. Set Up Python Backend

```bash
cd backend
python3 -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
cd ..
```

### 4. Start Development Servers

You need two terminal windows:

**Terminal 1 - Frontend:**
```bash
npm run dev
```
Frontend runs at http://localhost:5173

**Terminal 2 - Backend:**
```bash
cd backend
source venv/bin/activate
uvicorn main:app --reload --port 8000
```
Backend runs at http://localhost:8000

## Basic Usage

### 1. Open VizTrace

Navigate to http://localhost:5173 in your browser.

### 2. Select a Language

Use the dropdown in the top toolbar to select your language:
- Python, JavaScript, TypeScript (always available)
- Go, Java, Rust, C++ (requires additional setup)

### 3. Write Code

Enter code in the Monaco editor. Example:

```python
def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

result = factorial(5)
print(f"5! = {result}")
```

### 4. Click "Analyze"

This will:
1. Parse your code (generate AST)
2. Execute with tracing (capture variable states)
3. Display results in the visualization panels

### 5. Explore Visualizations

#### AST View
- Tree structure of your code
- Nodes for functions, loops, conditions, etc.
- Click nodes to highlight in editor

#### Call Graph
- Function relationships
- Recursion detection (red edges)
- Method calls and dependencies

#### Trace Table
- Step-by-step execution
- Variable values at each line
- Call/return events

#### Data Structure Views
- **Array View**: Index pointers (i, j, left, right)
- **HashMap View**: Bucket visualization with hash distribution

### 6. Use Playback Controls

| Control | Action |
|---------|--------|
| Play/Pause | Auto-step through execution |
| Step Forward | Next execution step |
| Step Back | Previous step |
| Speed Slider | Adjust playback speed |

## Language-Specific Setup

### Python

Works out of the box with the backend server.

**Client-side option**: Pyodide runs Python directly in the browser without needing the backend.

### JavaScript / TypeScript

Requires the Node.js service:

```bash
cd backend/js_service
npm install
node index.js  # Runs on port 3001
```

The backend automatically proxies to this service.

### Go

Option 1: Docker (recommended)
```bash
docker-compose up go-runner
```

Option 2: Native
```bash
cd backend/go_service
go run . --http  # Runs on port 8001
```

### Java

Option 1: Docker (recommended)
```bash
docker-compose up java-runner
```

Option 2: Native
```bash
cd backend/java_service
./build.sh  # Downloads JavaParser, compiles
```

### Rust

Option 1: Docker (recommended)
```bash
docker-compose up rust-runner
```

Option 2: Native
```bash
cd backend/rust_service
cargo build --release
```

### C++

Option 1: Docker (recommended)
```bash
docker-compose up cpp-runner
```

Option 2: Native (requires g++ and gdb)
```bash
# C++ service uses Python with GDB
# Just ensure g++ and gdb are installed
```

## Full Stack with Docker

Start everything with one command:

```bash
docker-compose up --build
```

This starts:
- Frontend (port 5173)
- Backend (port 8000)
- JS Service (port 3001)
- Java Runner (port 3002)
- Go Runner (port 3003)
- Rust Runner (port 3004)
- C++ Runner (port 3005)

## Troubleshooting

### "Analysis failed" error

1. Check the backend is running on port 8000
2. Check browser console for errors
3. Verify your code has no syntax errors

### Trace events not showing

1. Ensure your code actually executes (has statements, not just definitions)
2. Add a function call or print statement
3. Check for infinite loops (2-second timeout)

### Language service unavailable

1. Check the specific service is running
2. For Docker, check `docker-compose ps`
3. Check service logs: `docker-compose logs <service-name>`

### Slow execution (Rust)

Rust compilation is slow. First run may take 30+ seconds. Subsequent runs are faster due to incremental compilation.

## Next Steps

- [Architecture](architecture.md) - Understand how VizTrace works
- [Language Services](language-services.md) - Deep dive into each language tracer
- [API Reference](api-reference.md) - Backend API documentation
- [Deployment](deployment.md) - Production deployment guide
