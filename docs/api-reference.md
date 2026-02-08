# VizTrace API Reference

This document provides comprehensive documentation for the VizTrace backend API, a FastAPI application that provides code analysis, execution tracing, and repository review capabilities for multiple programming languages.

**Base URL:** `http://localhost:8000`

---

## Table of Contents

- [Overview](#overview)
- [Common Types](#common-types)
- [Python Endpoints](#python-endpoints)
  - [POST /analyze](#post-analyze)
  - [POST /run](#post-run)
  - [POST /format](#post-format)
- [JavaScript/TypeScript Endpoints](#javascripttypescript-endpoints)
  - [POST /analyze-js](#post-analyze-js)
  - [POST /run-js](#post-run-js)
  - [POST /run-ts](#post-run-ts)
- [Go Endpoints](#go-endpoints)
  - [POST /run-go](#post-run-go)
- [Java Endpoints](#java-endpoints)
  - [POST /run-java](#post-run-java)
- [Rust Endpoints](#rust-endpoints)
  - [POST /run-rust](#post-run-rust)
- [C++ Endpoints](#c-endpoints)
  - [POST /run-cpp](#post-run-cpp)
- [Repository Review Endpoints](#repository-review-endpoints)
  - [POST /repo/open](#post-repoopen)
  - [POST /repo/refs](#post-reporefs)
  - [POST /repo/session](#post-reposession)
  - [GET /repo/file](#get-repofile)
  - [GET /repo/changes](#get-repochanges)
  - [POST /repo/cleanup](#post-repocleanup)
- [Error Handling](#error-handling)
- [Rate Limits and Timeouts](#rate-limits-and-timeouts)

---

## Overview

VizTrace is a code visualization and tracing API that supports:

- **Static Analysis**: AST parsing, call graph generation, complexity analysis
- **Runtime Tracing**: Step-by-step execution with variable capture
- **Multi-language Support**: Python, JavaScript, TypeScript, Go, Java, Rust, C++
- **Repository Review**: Git-based code review with worktree isolation

### Authentication

Currently, the API does not require authentication. All endpoints are publicly accessible when the server is running.

### CORS

The API allows all origins (`*`) for cross-origin requests.

---

## Common Types

### Node

Represents a node in the AST graph.

```typescript
interface Node {
  id: string;           // Unique identifier (e.g., "FunctionDef_10_0")
  type: string;         // AST node type (e.g., "FunctionDef", "For", "If")
  label: string;        // Human-readable label (e.g., "def fibonacci(n)")
  line: number;         // Line number in source (1-indexed)
  column: number;       // Column offset (0-indexed)
  start_offset?: number; // Byte offset from start of file
  end_offset?: number;   // End byte offset
}
```

### Edge

Represents an edge in the AST or call graph.

```typescript
interface Edge {
  source: string;       // Source node ID
  target: string;       // Target node ID
  type: string;         // Edge type (e.g., "contains", "calls")
  line?: number;        // Line number of the call (for call graph edges)
  isRecursive?: boolean; // Whether this is a recursive call
}
```

### Graph

Container for nodes and edges.

```typescript
interface Graph {
  nodes: Node[];
  edges: Edge[];
}
```

### CallNode

Represents a function node in the call graph.

```typescript
interface CallNode {
  id: string;           // Function name or "<module>"
  type: string;         // "function" or "module"
  line: number;         // Line number of definition (0 for module)
}
```

### CallEdge

Represents a call relationship between functions.

```typescript
interface CallEdge {
  source: string;       // Caller function name
  target: string;       // Callee function name
  line: number;         // Line number of the call
  isRecursive: boolean; // True if function calls itself
}
```

### Complexity

Represents complexity analysis results.

```typescript
interface Complexity {
  complexity: string;   // Big-O notation (e.g., "O(n)", "O(n^2)", "O(log n)")
  confidence: string;   // "high", "medium", or "low"
  assumptions: string[]; // Assumptions made in analysis
  reasoning: string;    // Explanation of the analysis
}
```

### TraceEvent

Represents a single execution event during tracing.

```typescript
interface TraceEvent {
  type: 'line' | 'call' | 'return';
  line: number;                      // Current line number
  function?: string;                 // Current function name
  value?: string;                    // Return value (for 'return' events)
  locals?: Record<string, unknown>;  // Local variables at this point
}
```

### RunResponse

Standard response for code execution endpoints.

```typescript
interface RunResponse {
  stdout: string;         // Captured standard output
  stderr: string;         // Captured standard error
  events: TraceEvent[];   // Execution trace events
  terminated: boolean;    // Whether execution was terminated early
  reason: string | null;  // Reason for termination (if terminated)
}
```

---

## Python Endpoints

### POST /analyze

Analyze Python code and return AST, call graph, and complexity analysis.

#### Request

```typescript
interface AnalyzeRequest {
  code: string;  // Python source code to analyze
}
```

#### Response

```typescript
interface AnalyzeResponse {
  ast: {
    nodes: Node[];
    edges: Edge[];
  };
  callGraph: {
    nodes: CallNode[];
    edges: CallEdge[];
  };
  complexity: Complexity;
}
```

#### Example

```bash
curl -X POST http://localhost:8000/analyze \
  -H "Content-Type: application/json" \
  -d '{
    "code": "def fibonacci(n):\n    if n <= 1:\n        return n\n    return fibonacci(n-1) + fibonacci(n-2)\n\nresult = fibonacci(5)"
  }'
```

#### Example Response

```json
{
  "ast": {
    "nodes": [
      {
        "id": "Module_1_0",
        "type": "Module",
        "label": "Module",
        "line": 1,
        "column": 0,
        "start_offset": 0,
        "end_offset": 120
      },
      {
        "id": "FunctionDef_1_0",
        "type": "FunctionDef",
        "label": "def fibonacci(n)",
        "line": 1,
        "column": 0,
        "start_offset": 0,
        "end_offset": 95
      },
      {
        "id": "If_2_4",
        "type": "If",
        "label": "if n <= 1",
        "line": 2,
        "column": 4,
        "start_offset": 21,
        "end_offset": 51
      }
    ],
    "edges": [
      {
        "source": "Module_1_0",
        "target": "FunctionDef_1_0",
        "type": "contains"
      },
      {
        "source": "FunctionDef_1_0",
        "target": "If_2_4",
        "type": "contains"
      }
    ]
  },
  "callGraph": {
    "nodes": [
      {"id": "<module>", "type": "module", "line": 0},
      {"id": "fibonacci", "type": "function", "line": 1}
    ],
    "edges": [
      {"source": "fibonacci", "target": "fibonacci", "line": 4, "isRecursive": true},
      {"source": "<module>", "target": "fibonacci", "line": 6, "isRecursive": false}
    ]
  },
  "complexity": {
    "complexity": "O(2^n)",
    "confidence": "medium",
    "assumptions": [
      "n is the recursion depth",
      "Each call branches into two recursive calls"
    ],
    "reasoning": "Recursive function 'fibonacci' with 2 recursive calls"
  }
}
```

#### Errors

| Status | Description |
|--------|-------------|
| 400 | Syntax error in the provided code |
| 500 | Internal analysis failure |

---

### POST /run

Execute Python code safely with step-by-step tracing.

The code runs in a sandboxed subprocess with:
- Restricted builtins (only safe operations like `print`, `len`, `range`, etc.)
- No imports allowed
- 2-second timeout (default)
- Maximum 10,000 trace events

#### Request

```typescript
interface RunRequest {
  code: string;  // Python source code to execute
}
```

#### Response

```typescript
interface RunResponse {
  stdout: string;         // Captured standard output
  stderr: string;         // Captured standard error
  events: TraceEvent[];   // Execution trace events with locals
  terminated: boolean;    // Whether execution was terminated early
  reason: string | null;  // Reason for termination
}
```

#### Allowed Builtins

```
print, range, len, enumerate, list, dict, set, tuple,
int, float, str, bool, min, max, sum, abs, sorted,
reversed, zip, map, filter, any, all, True, False, None
```

#### Example

```bash
curl -X POST http://localhost:8000/run \
  -H "Content-Type: application/json" \
  -d '{
    "code": "def greet(name):\n    message = f\"Hello, {name}!\"\n    print(message)\n    return message\n\nresult = greet(\"World\")"
  }'
```

#### Example Response

```json
{
  "stdout": "Hello, World!\n",
  "stderr": "",
  "events": [
    {
      "type": "line",
      "line": 6,
      "function": "<module>",
      "locals": {}
    },
    {
      "type": "call",
      "line": 1,
      "function": "greet",
      "locals": {"name": "World"}
    },
    {
      "type": "line",
      "line": 2,
      "function": "greet",
      "locals": {"name": "World"}
    },
    {
      "type": "line",
      "line": 3,
      "function": "greet",
      "locals": {"name": "World", "message": "Hello, World!"}
    },
    {
      "type": "line",
      "line": 4,
      "function": "greet",
      "locals": {"name": "World", "message": "Hello, World!"}
    },
    {
      "type": "return",
      "line": 4,
      "function": "greet",
      "value": "'Hello, World!'",
      "locals": {"name": "World", "message": "Hello, World!"}
    },
    {
      "type": "line",
      "line": 6,
      "function": "<module>",
      "locals": {"result": "Hello, World!"}
    }
  ],
  "terminated": false,
  "reason": null
}
```

#### Termination Reasons

| Reason | Description |
|--------|-------------|
| `syntax_error` | Code has a syntax error |
| `execution_error` | Runtime error during execution |
| `Execution timed out after X seconds` | Code exceeded timeout |
| `Imports are not allowed: ...` | Code attempted to import modules |

---

### POST /format

Format Python code with consistent indentation.

Normalizes mixed tabs/spaces and fixes common paste issues.

#### Request

```typescript
interface FormatRequest {
  code: string;  // Python source code to format
}
```

#### Response

```typescript
interface FormatResponse {
  code: string;        // Formatted code
  success: boolean;    // Whether formatting succeeded
  error?: string;      // Error message (if any)
}
```

#### Example

```bash
curl -X POST http://localhost:8000/format \
  -H "Content-Type: application/json" \
  -d '{
    "code": "    def foo():\n        return 42"
  }'
```

#### Example Response

```json
{
  "code": "def foo():\n    return 42",
  "success": true
}
```

#### Notes

- Replaces tabs with 4 spaces
- Removes common leading whitespace
- Validates syntax before formatting
- Will attempt to format even with syntax errors (with warning)

---

## JavaScript/TypeScript Endpoints

These endpoints require the Node.js service to be running:

```bash
cd backend/js_service && npm start
```

### POST /analyze-js

Analyze JavaScript or TypeScript code and return AST, call graph, and complexity.

#### Request

```typescript
interface JSAnalyzeRequest {
  code: string;        // JavaScript/TypeScript source code
  typescript?: boolean; // Set to true for TypeScript (default: false)
}
```

#### Response

Same as `/analyze` response structure.

#### Example

```bash
curl -X POST http://localhost:8000/analyze-js \
  -H "Content-Type: application/json" \
  -d '{
    "code": "function fibonacci(n) {\n  if (n <= 1) return n;\n  return fibonacci(n-1) + fibonacci(n-2);\n}",
    "typescript": false
  }'
```

#### Errors

| Status | Description |
|--------|-------------|
| 400 | Parse error in the provided code |
| 503 | JS service not available |

---

### POST /run-js

Execute JavaScript code safely with tracing.

#### Request

```typescript
interface JSRunRequest {
  code: string;      // JavaScript source code to execute
  timeout?: number;  // Timeout in milliseconds (default: 2000)
}
```

#### Response

```typescript
interface RunResponse {
  stdout: string;
  stderr: string;
  events: TraceEvent[];
  terminated: boolean;
  reason: string | null;
}
```

#### Example

```bash
curl -X POST http://localhost:8000/run-js \
  -H "Content-Type: application/json" \
  -d '{
    "code": "function add(a, b) {\n  return a + b;\n}\nconsole.log(add(2, 3));",
    "timeout": 2000
  }'
```

#### Example Response

```json
{
  "stdout": "5\n",
  "stderr": "",
  "events": [
    {"type": "line", "line": 4, "function": "<module>", "locals": {}},
    {"type": "call", "line": 1, "function": "add", "locals": {"a": 2, "b": 3}},
    {"type": "return", "line": 2, "function": "add", "value": "5", "locals": {"a": 2, "b": 3}}
  ],
  "terminated": false,
  "reason": null
}
```

---

### POST /run-ts

Execute TypeScript code safely with tracing.

Transpiles TypeScript to JavaScript first, then runs with tracing.

#### Request

```typescript
interface TSRunRequest {
  code: string;      // TypeScript source code to execute
  timeout?: number;  // Timeout in milliseconds (default: 2000)
}
```

#### Response

Same as `/run-js` response.

#### Example

```bash
curl -X POST http://localhost:8000/run-ts \
  -H "Content-Type: application/json" \
  -d '{
    "code": "function greet(name: string): string {\n  return `Hello, ${name}!`;\n}\nconsole.log(greet(\"TypeScript\"));",
    "timeout": 2000
  }'
```

---

## Go Endpoints

Requires the Go service to be running:

```bash
cd backend/go_service && go run . --http
```

### POST /run-go

Execute Go code safely with tracing.

#### Request

```typescript
interface GoRunRequest {
  code: string;      // Go source code to execute
  timeout?: number;  // Timeout in milliseconds (default: 2000)
}
```

#### Response

```typescript
interface RunResponse {
  stdout: string;
  stderr: string;
  events: TraceEvent[];
  terminated: boolean;
  reason: string | null;
}
```

#### Example

```bash
curl -X POST http://localhost:8000/run-go \
  -H "Content-Type: application/json" \
  -d '{
    "code": "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"Hello, Go!\")\n}",
    "timeout": 2000
  }'
```

#### Errors

| Status | Description |
|--------|-------------|
| 503 | Go service not available |

---

## Java Endpoints

Requires Java setup:

```bash
cd backend/java_service && ./build.sh
```

### POST /run-java

Execute Java code safely with AST instrumentation tracing.

Uses JavaParser for AST transformation to inject tracing calls.

#### Requirements

- JDK 11 or later
- JavaParser library (downloaded by build.sh)

#### Request

```typescript
interface JavaRunRequest {
  code: string;      // Java source code to execute
  timeout?: number;  // Timeout in milliseconds (default: 2000)
}
```

#### Response

```typescript
interface RunResponse {
  stdout: string;
  stderr: string;
  events: TraceEvent[];
  terminated: boolean;
  reason: string | null;
}
```

#### Example

```bash
curl -X POST http://localhost:8000/run-java \
  -H "Content-Type: application/json" \
  -d '{
    "code": "public class Main {\n    public static void main(String[] args) {\n        System.out.println(\"Hello, Java!\");\n    }\n}",
    "timeout": 2000
  }'
```

#### Errors

| Status | Description |
|--------|-------------|
| 503 | Java service not available. Run `backend/java_service/build.sh` |

---

## Rust Endpoints

Requires Rust setup:

```bash
cd backend/rust_service && cargo build --release
```

### POST /run-rust

Execute Rust code safely with AST macro injection tracing.

Uses the `syn` crate for AST transformation to inject tracing calls.

#### Requirements

- Rust toolchain (cargo, rustc)
- The rust_tracer binary (built from backend/rust_service)

#### Request

```typescript
interface RustRunRequest {
  code: string;      // Rust source code to execute
  timeout?: number;  // Timeout in milliseconds (default: 30000)
}
```

**Note:** Default timeout is 30 seconds as Rust compilation can be slow.

#### Response

```typescript
interface RunResponse {
  stdout: string;
  stderr: string;
  events: TraceEvent[];
  terminated: boolean;
  reason: string | null;
}
```

#### Example

```bash
curl -X POST http://localhost:8000/run-rust \
  -H "Content-Type: application/json" \
  -d '{
    "code": "fn main() {\n    println!(\"Hello, Rust!\");\n}",
    "timeout": 30000
  }'
```

#### Errors

| Status | Description |
|--------|-------------|
| 503 | Rust service not available |

---

## C++ Endpoints

### POST /run-cpp

Execute C++ code safely with GDB/MI tracing.

Uses GDB Machine Interface for step-through debugging, enabling detailed variable inspection at each step.

#### Requirements

- g++ compiler (for compilation)
- gdb (for debugging)

The code is compiled with debug symbols (`-g -O0`) and executed under GDB control.

#### Request

```typescript
interface CppRunRequest {
  code: string;       // C++ source code to execute
  timeout?: number;   // Timeout in seconds (default: 5.0)
}
```

**Note:** Timeout is in seconds (float), not milliseconds.

#### Response

```typescript
interface RunResponse {
  stdout: string;
  stderr: string;
  events: TraceEvent[];
  terminated: boolean;
  reason: string | null;
}
```

#### Example

```bash
curl -X POST http://localhost:8000/run-cpp \
  -H "Content-Type: application/json" \
  -d '{
    "code": "#include <iostream>\n\nint main() {\n    std::cout << \"Hello, C++!\" << std::endl;\n    return 0;\n}",
    "timeout": 5.0
  }'
```

#### Errors

| Status | Description |
|--------|-------------|
| 503 | C++ service not available |

---

## Repository Review Endpoints

These endpoints provide Git-based code review capabilities with worktree isolation for comparing different versions of code.

### POST /repo/open

Validate and open a git repository.

#### Request

```typescript
interface RepoOpenRequest {
  path: string;  // Absolute path to the git repository
}
```

#### Response

```typescript
interface RepoOpenResponse {
  head_sha: string;       // Current HEAD commit SHA
  default_branch: string; // Default branch name (e.g., "main", "master")
}
```

#### Example

```bash
curl -X POST http://localhost:8000/repo/open \
  -H "Content-Type: application/json" \
  -d '{
    "path": "/path/to/your/repo"
  }'
```

#### Example Response

```json
{
  "head_sha": "abc123def456789...",
  "default_branch": "main"
}
```

#### Errors

| Status | Description |
|--------|-------------|
| 400 | Path does not exist, is not a directory, or is not a git repository |
| 500 | Failed to open repo |

---

### POST /repo/refs

List branches and recent commits in a repository.

#### Request

```typescript
interface RepoRefsRequest {
  repo_path: string;  // Absolute path to the git repository
}
```

#### Response

```typescript
interface RepoRefsResponse {
  branches: RefInfo[];
  commits: CommitInfo[];
}

interface RefInfo {
  name: string;  // Branch name
  sha: string;   // Commit SHA
}

interface CommitInfo {
  sha: string;     // Commit SHA
  message: string; // Commit message (first line)
  author: string;  // Author name
  date: string;    // Commit date (ISO format)
}
```

#### Example

```bash
curl -X POST http://localhost:8000/repo/refs \
  -H "Content-Type: application/json" \
  -d '{
    "repo_path": "/path/to/your/repo"
  }'
```

#### Example Response

```json
{
  "branches": [
    {"name": "main", "sha": "abc123..."},
    {"name": "feature/new-api", "sha": "def456..."}
  ],
  "commits": [
    {
      "sha": "abc123...",
      "message": "Add new API endpoint",
      "author": "John Doe",
      "date": "2024-01-15 10:30:00 -0500"
    }
  ]
}
```

---

### POST /repo/session

Create a review session with worktrees for base and head refs.

This creates isolated worktrees for comparing two versions of the codebase.

#### Request

```typescript
interface SessionRequest {
  repo_path: string;  // Absolute path to the git repository
  base_ref: string;   // Base ref (branch, tag, or SHA)
  head_ref: string;   // Head ref (branch, tag, or SHA)
}
```

#### Response

```typescript
interface SessionResponse {
  session_id: string;     // Unique session identifier
  base_sha: string;       // Resolved base commit SHA
  head_sha: string;       // Resolved head commit SHA
  base_worktree: string;  // Path to base worktree
  head_worktree: string;  // Path to head worktree
}
```

#### Example

```bash
curl -X POST http://localhost:8000/repo/session \
  -H "Content-Type: application/json" \
  -d '{
    "repo_path": "/path/to/your/repo",
    "base_ref": "main",
    "head_ref": "feature/new-api"
  }'
```

#### Example Response

```json
{
  "session_id": "a1b2c3d4e5f6g7h8",
  "base_sha": "abc123def456...",
  "head_sha": "789xyz012abc...",
  "base_worktree": "/path/to/.worktrees/a1b2c3d4e5f6g7h8/base",
  "head_worktree": "/path/to/.worktrees/a1b2c3d4e5f6g7h8/head"
}
```

---

### GET /repo/file

Get file content from a worktree.

#### Query Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `session_id` | string | Session identifier |
| `side` | string | "base" or "head" |
| `path` | string | Relative path to file within the worktree |

#### Response

```typescript
interface FileResponse {
  content: string;  // File content as UTF-8 string
}
```

#### Example

```bash
curl "http://localhost:8000/repo/file?session_id=a1b2c3d4e5f6g7h8&side=head&path=src/main.py"
```

#### Example Response

```json
{
  "content": "def main():\n    print('Hello, World!')\n"
}
```

#### Errors

| Status | Description |
|--------|-------------|
| 400 | Session not found or path traversal detected |
| 404 | File not found |
| 500 | Failed to read file |

#### Security

Path traversal attacks are prevented. Requests for paths like `../../../etc/passwd` will be rejected.

---

### GET /repo/changes

Get changed files and symbols for a session.

Returns Python files with their changed functions/classes.

#### Query Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `session_id` | string | Session identifier |

#### Response

```typescript
interface ChangesResponse {
  changed_files: ChangedFile[];
}

interface ChangedFile {
  path: string;                    // File path relative to repo root
  status: 'M' | 'A' | 'D';        // Modified, Added, Deleted
  changed_symbols: ChangedSymbol[];
}

interface ChangedSymbol {
  name: string;           // Symbol name (e.g., "fibonacci")
  qualified_name: string; // Full name (e.g., "MyClass.fibonacci")
  kind: 'function' | 'class' | 'method';
  start_line: number;     // Start line of the symbol
  end_line: number;       // End line of the symbol
  parent?: string;        // Parent class name (for methods)
  change_type: 'added' | 'modified' | 'deleted';
}
```

#### Example

```bash
curl "http://localhost:8000/repo/changes?session_id=a1b2c3d4e5f6g7h8"
```

#### Example Response

```json
{
  "changed_files": [
    {
      "path": "src/utils.py",
      "status": "M",
      "changed_symbols": [
        {
          "name": "calculate_total",
          "qualified_name": "calculate_total",
          "kind": "function",
          "start_line": 15,
          "end_line": 25,
          "change_type": "modified"
        },
        {
          "name": "validate_input",
          "qualified_name": "validate_input",
          "kind": "function",
          "start_line": 30,
          "end_line": 45,
          "change_type": "added"
        }
      ]
    }
  ]
}
```

---

### POST /repo/cleanup

Cleanup session worktrees.

Call this endpoint when done with a review session to free disk space.

#### Query Parameters

| Parameter | Type | Description |
|-----------|------|-------------|
| `session_id` | string | Session identifier |

#### Response

```typescript
interface CleanupResponse {
  status: string;  // "cleaned"
}
```

#### Example

```bash
curl -X POST "http://localhost:8000/repo/cleanup?session_id=a1b2c3d4e5f6g7h8"
```

#### Example Response

```json
{
  "status": "cleaned"
}
```

#### Errors

| Status | Description |
|--------|-------------|
| 404 | Session not found |
| 500 | Cleanup failed |

---

## Error Handling

All endpoints return errors in a consistent format:

```typescript
interface ErrorResponse {
  detail: string;  // Human-readable error message
}
```

### HTTP Status Codes

| Code | Description |
|------|-------------|
| 200 | Success |
| 400 | Bad Request - Invalid input (syntax errors, validation failures) |
| 404 | Not Found - Resource not found (file, session) |
| 500 | Internal Server Error - Unexpected server error |
| 503 | Service Unavailable - Language service not available |

### Example Error Response

```json
{
  "detail": "Syntax error in code: invalid syntax at line 5"
}
```

---

## Rate Limits and Timeouts

### Execution Timeouts

| Language | Default Timeout | Maximum Events |
|----------|-----------------|----------------|
| Python | 2 seconds | 10,000 events |
| JavaScript | 2 seconds | - |
| TypeScript | 2 seconds | - |
| Go | 2 seconds | - |
| Java | 2 seconds | - |
| Rust | 30 seconds | - |
| C++ | 5 seconds | - |

### Git Operations

- Git command timeout: 30 seconds
- Maximum commits listed: 50

### Rate Limits

Currently, there are no rate limits imposed by the API. However, each execution runs in isolation with enforced timeouts to prevent resource exhaustion.

---

## Starting the Services

### Main API Server

```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

### JavaScript/TypeScript Service

```bash
cd backend/js_service
npm install
npm start
```

### Go Service

```bash
cd backend/go_service
go run . --http
```

### Java Service

```bash
cd backend/java_service
./build.sh
```

### Rust Service

```bash
cd backend/rust_service
cargo build --release
```

### C++ Service

No separate service required. Requires `g++` and `gdb` to be installed.
