# VizTrace Language Execution Services

VizTrace is a polyglot code visualizer that supports step-through execution with trace capture for 7 programming languages. This document provides comprehensive documentation for each language tracer, explaining how they work, their key files, trace event formats, security considerations, and setup requirements.

## Table of Contents

1. [Overview](#overview)
2. [Unified Trace Event Format](#unified-trace-event-format)
3. [Python](#python)
4. [JavaScript](#javascript)
5. [TypeScript](#typescript)
6. [Go](#go)
7. [Java](#java)
8. [Rust](#rust)
9. [C++](#c)

---

## Overview

Each language service in VizTrace follows a similar pattern:

1. **Parse/Validate** - Check user code for syntax errors and security issues
2. **Instrument** - Transform the code to inject trace calls (where applicable)
3. **Execute** - Run the code in a sandboxed environment with timeout
4. **Capture** - Collect trace events (line, call, return) with local variable state
5. **Return** - Serialize results as JSON matching the frontend format

The approaches differ by language:
- **Interpreted languages** (Python, JavaScript, TypeScript): Use runtime tracing or AST instrumentation
- **Compiled languages** (Go, Java, Rust): Use AST transformation to inject trace library calls
- **Native languages** (C++): Use debugger-based tracing via GDB/MI

---

## Unified Trace Event Format

All language services produce trace events in a unified JSON format consumed by the frontend:

```json
{
  "stdout": "Program output here",
  "stderr": "Error output if any",
  "events": [
    {
      "type": "call",
      "line": 5,
      "function": "fibonacci",
      "locals": {"n": 5}
    },
    {
      "type": "line",
      "line": 6,
      "function": "fibonacci",
      "locals": {"n": 5}
    },
    {
      "type": "return",
      "line": 8,
      "function": "fibonacci",
      "value": "5",
      "locals": {"n": 5}
    }
  ],
  "terminated": false,
  "reason": null
}
```

### Event Types

| Type | Description |
|------|-------------|
| `line` | A line of code was executed |
| `call` | A function/method was entered |
| `return` | A function/method returned (includes return value) |

### Common Fields

| Field | Type | Description |
|-------|------|-------------|
| `type` | string | Event type: "line", "call", or "return" |
| `line` | number | Source line number |
| `function` | string | Current function name (optional for line events) |
| `locals` | object | Dictionary of variable names to serialized values |
| `value` | string | Return value (only for return events) |

---

## Python

Python tracing uses the built-in `sys.settrace()` mechanism, which provides a callback for every line execution, function call, and return.

### Approach

VizTrace offers two Python execution options:

1. **Backend Execution** (`backend/runtime/safe_runner.py`) - Server-side execution in a subprocess
2. **Client-side Execution** (`src/runtimes/pyodide.ts`) - Browser-based execution using Pyodide (WebAssembly Python)

Both use the same `sys.settrace()` approach but differ in their sandboxing:

```python
def trace_function(frame, event, arg):
    """Trace function called by Python for each event."""
    if event == 'line':
        # Capture line execution with locals
        events.append({
            "type": "line",
            "line": frame.f_lineno,
            "function": frame.f_code.co_name,
            "locals": serialize_locals(frame.f_locals)
        })
    elif event == 'call':
        # Capture function entry
        events.append({...})
    elif event == 'return':
        # Capture function return with value
        events.append({..., "value": repr(arg)})
    return trace_function

sys.settrace(trace_function)
exec(user_code)
sys.settrace(None)
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/runtime/safe_runner.py` | Server-side sandboxed execution with subprocess isolation |
| `src/runtimes/pyodide.ts` | Client-side browser execution using Pyodide WebAssembly |
| `src/runtimes/index.ts` | Runtime exports and unified interface |

### Security Considerations

**Backend (safe_runner.py):**
- Subprocess isolation - code runs in a separate Python process
- Restricted builtins whitelist (only safe operations like `print`, `range`, `len`, etc.)
- Import statements are blocked via AST validation
- 2-second timeout enforced via `subprocess.run(timeout=...)`
- Maximum 10,000 events to prevent memory exhaustion

**Client-side (pyodide.ts):**
- WebAssembly sandbox (browser security model)
- Restricted builtins dictionary (no `open`, no `__import__`)
- Import statements blocked via regex validation
- 2-second timeout via `Promise.race()`
- Maximum 10,000 events limit

### Setup Requirements

**Backend:**
```bash
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
```

**Client-side:**
No setup required - Pyodide is loaded from CDN on first use.

### Example Trace Output

**Input code:**
```python
def add(a, b):
    result = a + b
    return result

x = add(2, 3)
print(x)
```

**Trace events:**
```json
[
  {"type": "line", "line": 5, "function": "<module>", "locals": {}},
  {"type": "call", "line": 1, "function": "add", "locals": {"a": 2, "b": 3}},
  {"type": "line", "line": 2, "function": "add", "locals": {"a": 2, "b": 3}},
  {"type": "line", "line": 3, "function": "add", "locals": {"a": 2, "b": 3, "result": 5}},
  {"type": "return", "line": 3, "function": "add", "value": "5", "locals": {"a": 2, "b": 3, "result": 5}},
  {"type": "line", "line": 6, "function": "<module>", "locals": {"x": 5}}
]
```

---

## JavaScript

JavaScript tracing uses Babel AST instrumentation to inject trace calls into the code, then executes in a Node.js VM sandbox.

### Approach

1. **Parse** - Use `@babel/parser` to create an AST
2. **Transform** - Walk the AST with `@babel/traverse` and inject `__trace()` calls
3. **Generate** - Convert back to source with `@babel/generator`
4. **Execute** - Run in Node.js `vm.runInContext()` with restricted globals

The instrumenter injects trace calls:
- Before each statement: `__trace({type: "line", line: N, fn: "funcName", locals: {...}})`
- At function entry: `__trace({type: "call", line: N, fn: "funcName", locals: {...}})`

```javascript
// Original code
function add(a, b) {
    return a + b;
}

// Instrumented code
function add(a, b) {
    __trace({type: "call", line: 1, fn: "add", locals: {a, b}});
    __trace({type: "line", line: 2, fn: "add", locals: {}});
    return a + b;
}
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/js_service/parser.js` | Babel AST parsing and graph generation |
| `backend/js_service/instrumenter.js` | AST transformation to inject trace calls |
| `backend/js_service/runner.js` | VM sandbox execution with `__trace` callback |
| `backend/js_service/ts_runner.js` | TypeScript transpilation wrapper |

### Security Considerations

- Node.js `vm` module provides execution sandbox
- Restricted globals whitelist (Array, Object, Math, JSON, etc.)
- No `require()`, `process`, `fs`, or other Node.js modules
- No `setInterval` (throws error if called)
- `setTimeout` is stubbed (returns immediately)
- 2-second timeout via `vm.runInContext({timeout: ...})`
- Maximum 10,000 events limit

### Setup Requirements

```bash
cd backend/js_service
npm install
```

Dependencies:
- `@babel/parser` - JavaScript/TypeScript parsing
- `@babel/traverse` - AST traversal
- `@babel/generator` - Code generation
- `@babel/types` - AST node creation

### Example Trace Output

**Input code:**
```javascript
function fibonacci(n) {
    if (n <= 1) return n;
    return fibonacci(n - 1) + fibonacci(n - 2);
}
console.log(fibonacci(3));
```

**Trace events:**
```json
[
  {"type": "line", "line": 5, "function": "__main__", "locals": {}},
  {"type": "call", "line": 1, "function": "fibonacci", "locals": {"n": 3}},
  {"type": "line", "line": 2, "function": "fibonacci", "locals": {}},
  {"type": "line", "line": 3, "function": "fibonacci", "locals": {}},
  {"type": "call", "line": 1, "function": "fibonacci", "locals": {"n": 2}},
  ...
]
```

---

## TypeScript

TypeScript tracing transpiles the code to JavaScript using esbuild, then uses the JavaScript runner.

### Approach

1. **Transpile** - Use esbuild to convert TypeScript to JavaScript (ES2020, CommonJS)
2. **Instrument** - Apply the JavaScript instrumenter to the transpiled code
3. **Execute** - Run in the JavaScript VM sandbox

```javascript
// ts_runner.js
const result = await esbuild.transform(tsCode, {
    loader: 'ts',
    target: 'es2020',
    format: 'cjs'
});
return run(result.code, timeout);
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/js_service/ts_runner.js` | TypeScript transpilation and execution wrapper |
| `backend/js_service/instrumenter.js` | Same instrumenter as JavaScript |
| `backend/js_service/runner.js` | Same runner as JavaScript |

### Security Considerations

Same as JavaScript - the transpiled code runs in the same VM sandbox.

### Setup Requirements

```bash
cd backend/js_service
npm install esbuild
```

### Example Trace Output

**Input code:**
```typescript
function greet(name: string): string {
    const message = `Hello, ${name}!`;
    return message;
}
console.log(greet("World"));
```

**Trace events:**
```json
[
  {"type": "line", "line": 5, "function": "__main__", "locals": {}},
  {"type": "call", "line": 1, "function": "greet", "locals": {"name": "World"}},
  {"type": "line", "line": 2, "function": "greet", "locals": {}},
  {"type": "line", "line": 3, "function": "greet", "locals": {"message": "Hello, World!"}},
  {"type": "return", "line": 3, "function": "greet", "locals": {"message": "Hello, World!"}, "return_value": "Hello, World!"}
]
```

---

## Go

Go tracing uses the `go/ast` package to transform source code, injecting calls to a trace library that records events.

### Approach

1. **Parse** - Use `go/parser` to create an AST
2. **Transform** - Walk the AST and inject `trace.Line()`, `trace.Call()`, `trace.Return()` calls
3. **Create Module** - Set up a temp directory with `go.mod` and the trace package
4. **Build** - Compile with `go build`
5. **Execute** - Run the binary with timeout, parse trace output from stdout

The instrumenter adds trace import and injects calls:

```go
// Original code
func fibonacci(n int) int {
    if n <= 1 {
        return n
    }
    return fibonacci(n-1) + fibonacci(n-2)
}

// Instrumented code
func fibonacci(n int) int {
    trace.Call("fibonacci", 1, map[string]interface{}{"n": n})
    trace.Line(2, map[string]interface{}{"n": n})
    if n <= 1 {
        trace.Line(3, map[string]interface{}{"n": n})
        trace.Return("fibonacci", 3, n)
        return n
    }
    trace.Line(5, map[string]interface{}{"n": n})
    trace.Return("fibonacci", 5, nil)
    return fibonacci(n-1) + fibonacci(n-2)
}
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/go_service/main.go` | HTTP server and CLI entry point |
| `backend/go_service/instrumenter.go` | AST transformation using `go/ast` |
| `backend/go_service/trace.go` | Trace library source (copied into user project) |
| `backend/go_service/runner.go` | Project setup, compilation, and execution |
| `backend/go_service/Dockerfile` | Container configuration |

### Trace Library

The trace package provides three functions:
- `trace.Call(funcName, line, locals)` - Record function entry
- `trace.Line(line, locals)` - Record line execution
- `trace.Return(funcName, line, value)` - Record function return

Events are stored in a mutex-protected slice and serialized to JSON at program end.

### Security Considerations

- Code runs in isolated temp directory
- Restricted environment variables (PATH, HOME, TMPDIR only)
- 2-second execution timeout
- 30-second build timeout
- GOPROXY=off prevents network access during build
- Temp directory cleaned up after execution

### Setup Requirements

```bash
# Go 1.21+ required
go version

# Build the service
cd backend/go_service
go build -o go_service .

# Or run directly
go run .
```

### Trace Output Format

The instrumented program prints trace events with markers:
```
__TRACE_EVENTS__
[{"type":"line","line":5,"locals":{...}}, ...]
__TRACE_END__
```

The runner parses these markers to extract events from stdout.

### Example Trace Output

**Input code:**
```go
package main

import "fmt"

func main() {
    x := 10
    y := 20
    sum := x + y
    fmt.Println(sum)
}
```

**Trace events:**
```json
[
  {"type": "call", "line": 5, "function": "main", "locals": {}},
  {"type": "line", "line": 6, "locals": {"x": 10}},
  {"type": "line", "line": 7, "locals": {"x": 10, "y": 20}},
  {"type": "line", "line": 8, "locals": {"x": 10, "y": 20, "sum": 30}},
  {"type": "line", "line": 9, "locals": {"x": 10, "y": 20, "sum": 30}}
]
```

---

## Java

Java tracing uses JavaParser for AST instrumentation, injecting calls to a Tracer helper class.

### Approach

1. **Parse** - Use JavaParser to create an AST
2. **Transform** - Visit the AST and inject `Tracer.line()`, `Tracer.call()`, `Tracer.returnValue()` calls
3. **Setup** - Create temp directory with instrumented code and Tracer/TraceEvent classes
4. **Compile** - Run `javac` on all files
5. **Execute** - Run with `java -Xmx128m` (memory limited) with timeout
6. **Parse** - Extract trace events from `__TRACE_START__...__TRACE_END__` markers

The instrumenter transforms code like this:

```java
// Original
public static int add(int a, int b) {
    int sum = a + b;
    return sum;
}

// Instrumented
public static int add(int a, int b) {
    javaservice.Tracer.call("add", 1, javaservice.Tracer.buildLocals("a", a, "b", b));
    javaservice.Tracer.line(2, javaservice.Tracer.buildLocals("a", a, "b", b));
    int sum = a + b;
    javaservice.Tracer.line(3, javaservice.Tracer.buildLocals("a", a, "b", b, "sum", sum));
    {
        var __returnValue__ = sum;
        javaservice.Tracer.returnValue("add", 3, javaservice.Tracer.toJsonValue(__returnValue__));
        return __returnValue__;
    }
}
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/java_service/Instrumenter.java` | JavaParser AST transformation |
| `backend/java_service/Tracer.java` | Trace helper class with event collection |
| `backend/java_service/TraceEvent.java` | Event data class with JSON serialization |
| `backend/java_service/Runner.java` | Compilation and execution coordinator |
| `backend/java_service/build.sh` | Build script for the service |
| `backend/java_service/Dockerfile` | Container configuration |

### Tracer Library

The Tracer class provides:
- `Tracer.line(line, localsJson)` - Record line execution
- `Tracer.call(method, line, localsJson)` - Record method entry
- `Tracer.returnValue(method, line, value)` - Record method return
- `Tracer.buildLocals(name1, val1, name2, val2, ...)` - Build locals JSON
- `Tracer.toJsonValue(value)` - Convert Java value to JSON string
- `Tracer.outputEvents()` - Print collected events with markers

### Security Considerations

- Execution in isolated temp directory
- Memory limit: `-Xmx128m` (128MB heap)
- 2-second execution timeout
- No security manager (deprecated in modern Java) - relies on timeout/memory limits
- Maximum 10,000 events
- Maximum 100KB output size
- Temp directory cleaned up after execution

### Setup Requirements

```bash
# Java 17+ required
java --version

# JavaParser dependency
cd backend/java_service
./build.sh

# Dependencies (in build.sh):
# - com.github.javaparser:javaparser-core
```

### Example Trace Output

**Input code:**
```java
public class Test {
    public static void main(String[] args) {
        int[] arr = {1, 2, 3};
        int sum = 0;
        for (int i = 0; i < arr.length; i++) {
            sum += arr[i];
        }
        System.out.println(sum);
    }
}
```

**Trace events:**
```json
[
  {"type": "call", "line": 2, "function": "main", "locals": {"args": []}},
  {"type": "line", "line": 3, "locals": {"args": [], "arr": [1, 2, 3]}},
  {"type": "line", "line": 4, "locals": {"arr": [1, 2, 3], "sum": 0}},
  {"type": "line", "line": 5, "locals": {"arr": [1, 2, 3], "sum": 0, "i": 0}},
  {"type": "line", "line": 6, "locals": {"arr": [1, 2, 3], "sum": 1, "i": 0}},
  ...
]
```

---

## Rust

Rust tracing uses the `syn` crate to parse and transform Rust source code, injecting trace macro calls.

### Approach

1. **Parse** - Use `syn::parse_file()` to create an AST
2. **Transform** - Implement `VisitMut` trait to inject trace calls
3. **Wrap** - Add trace module with `lazy_static` global event storage
4. **Create Project** - Set up temp Cargo project with dependencies
5. **Build** - Run `cargo build`
6. **Execute** - Run the binary, parse trace events from stderr markers

The instrumenter uses Rust's macro system:

```rust
// Original
fn add(a: i32, b: i32) -> i32 {
    let sum = a + b;
    sum
}

// Instrumented
fn add(a: i32, b: i32) -> i32 {
    trace::trace_call("add", 1, trace::trace_locals!("a" => (&a).to_trace_value(), "b" => (&b).to_trace_value()));
    trace::trace_line(2, trace::trace_locals!("a" => (&a).to_trace_value(), "b" => (&b).to_trace_value()));
    let sum = a + b;
    trace::trace_line(3, trace::trace_locals!("a" => (&a).to_trace_value(), "b" => (&b).to_trace_value(), "sum" => (&sum).to_trace_value()));
    trace::trace_return("add", 3, Some(serde_json::json!("returned")));
    sum
}
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/rust_service/instrumenter.rs` | `syn` AST transformation with `VisitMut` |
| `backend/rust_service/trace.rs` | Trace module with event storage and `ToTraceValue` trait |
| `backend/rust_service/runner.rs` | Cargo project setup and execution |
| `backend/rust_service/main.rs` | HTTP server entry point |
| `backend/rust_service/Cargo.toml` | Service dependencies |
| `backend/rust_service/Dockerfile` | Container configuration |

### Trace Module

The trace module provides:
- `trace::trace_line(line, locals)` - Record line execution
- `trace::trace_call(func, line, locals)` - Record function entry
- `trace::trace_return(func, line, value)` - Record function return
- `trace::get_events_json()` - Serialize events to JSON string
- `trace::trace_locals!` - Macro to build locals HashMap
- `ToTraceValue` trait - Implemented for common Rust types (primitives, Vec, HashMap, Option, Result, tuples)

Events are stored in a `Mutex<Vec<TraceEvent>>` using `lazy_static`.

### Security Considerations

- Execution in isolated temp directory
- 30-second total timeout (compile + execute)
- Debug mode by default (faster compile)
- `GOPROXY=off` style isolation not needed (Cargo.lock)
- Temp directory cleaned up after execution
- Binary runs with restricted environment

### Setup Requirements

```bash
# Rust toolchain required
rustc --version
cargo --version

# Build the service
cd backend/rust_service
cargo build --release

# Dependencies (in Cargo.toml):
# - syn = { version = "2.0", features = ["full", "visit-mut"] }
# - quote = "1.0"
# - proc-macro2 = "1.0"
# - serde_json = "1.0"
# - lazy_static = "1.4"
# - anyhow = "1.0"
# - tempfile = "3.0"
# - regex-lite = "0.1"
```

### Trace Output Format

The instrumented program prints to stderr with markers:
```
__TRACE_EVENTS_START__
[{"type":"call","line":1,"function":"main","locals":{}}, ...]
__TRACE_EVENTS_END__
```

### Example Trace Output

**Input code:**
```rust
fn factorial(n: u32) -> u32 {
    if n <= 1 {
        return 1;
    }
    n * factorial(n - 1)
}

fn main() {
    let result = factorial(5);
    println!("{}", result);
}
```

**Trace events:**
```json
[
  {"type": "call", "line": 8, "function": "main", "locals": {}},
  {"type": "line", "line": 9, "locals": {}},
  {"type": "call", "line": 1, "function": "factorial", "locals": {"n": 5}},
  {"type": "line", "line": 2, "locals": {"n": 5}},
  {"type": "line", "line": 5, "locals": {"n": 5}},
  {"type": "call", "line": 1, "function": "factorial", "locals": {"n": 4}},
  ...
  {"type": "return", "line": 5, "function": "factorial", "return_value": "returned"},
  {"type": "line", "line": 10, "locals": {"result": 120}}
]
```

---

## C++

C++ tracing uses GDB Machine Interface (GDB/MI) for debugger-based step-through execution, avoiding source code modification.

### Approach

Unlike other languages, C++ uses a fundamentally different approach - debugging rather than instrumentation:

1. **Validate** - Check source for dangerous patterns (system calls, network, filesystem)
2. **Compile** - Use `g++ -g -O0 -std=c++17` for debug symbols without optimization
3. **Start GDB** - Launch `gdb --interpreter=mi` connected to the executable
4. **Set Breakpoint** - Break at `main()`
5. **Step Through** - Use `-exec-step` (step into) to trace each line
6. **Capture State** - Use `-stack-list-variables` to get locals at each stop
7. **Parse MI Output** - Convert GDB/MI records to trace events

```
$ gdb --interpreter=mi ./program
(gdb)
-break-insert main
^done,bkpt={number="1",type="breakpoint",...}
-exec-run
*stopped,reason="breakpoint-hit",frame={func="main",line="5",...}
-stack-list-variables 1
^done,variables=[{name="x",value="10"},{name="y",value="20"}]
-exec-step
*stopped,reason="end-stepping-range",frame={func="main",line="6",...}
```

### Key Files

| File | Purpose |
|------|---------|
| `backend/cpp_service/runner.py` | Main execution coordinator, GDB controller |
| `backend/cpp_service/mi_parser.py` | GDB/MI protocol output parser |
| `backend/cpp_service/Dockerfile` | Container with g++ and gdb |
| `backend/cpp_service/__init__.py` | Package exports |

### GDB/MI Protocol

The Machine Interface uses these record types:

| Record | Format | Description |
|--------|--------|-------------|
| Result | `^done,key=value` | Command completed |
| Exec Async | `*stopped,reason=...` | Execution state changed |
| Status Async | `+download` | Status notification |
| Notify Async | `=breakpoint-modified` | GDB state notification |
| Console Stream | `~"message"` | GDB console output |
| Target Stream | `@"message"` | Program stdout |
| Log Stream | `&"message"` | GDB log message |

### GDBController Methods

The `GDBController` class provides async methods:
- `start()` - Start GDB process
- `stop()` - Terminate GDB
- `set_breakpoint_main()` - Set breakpoint at main
- `run_program()` - Start execution
- `step_into()` - Step to next line (into functions)
- `step_line()` - Step over (skip function internals)
- `step_out()` - Step out of current function
- `get_locals()` - Get local variables
- `get_all_variables()` - Get locals + arguments
- `trace_execution()` - Full step-through trace

### Security Considerations

**Code Validation:**
- Block dangerous includes: `<fstream>`, `<filesystem>`, `<sys/*>`, `<unistd.h>`, `<windows.h>`
- Block dangerous functions: `system()`, `exec*()`, `fork()`, `popen()`, `socket()`, `connect()`
- Block inline assembly: `asm()`, `__asm`
- Require `main()` function

**Execution Security:**
- Isolated temp directory
- 5-second default execution timeout
- GDB process killed on timeout
- No network access from executed code
- Temp directory cleaned up after execution

### Setup Requirements

```bash
# Requires GDB and g++ (C++17)
gdb --version
g++ --version

# Install on macOS
brew install gdb
# Note: GDB on macOS requires code signing for debugging

# Install on Ubuntu/Debian
apt install gdb g++

# Install on Fedora/RHEL
dnf install gdb gcc-c++
```

### Example Trace Output

**Input code:**
```cpp
#include <iostream>
using namespace std;

int fibonacci(int n) {
    if (n <= 1) {
        return n;
    }
    return fibonacci(n - 1) + fibonacci(n - 2);
}

int main() {
    int result = fibonacci(5);
    cout << result << endl;
    return 0;
}
```

**Trace events:**
```json
[
  {"type": "call", "line": 11, "function": "main", "locals": {}},
  {"type": "line", "line": 12, "function": "main", "locals": {}},
  {"type": "call", "line": 4, "function": "fibonacci", "locals": {"n": 5}},
  {"type": "line", "line": 5, "function": "fibonacci", "locals": {"n": 5}},
  {"type": "line", "line": 8, "function": "fibonacci", "locals": {"n": 5}},
  {"type": "call", "line": 4, "function": "fibonacci", "locals": {"n": 4}},
  ...
  {"type": "return", "line": 6, "function": "fibonacci", "locals": {"n": 1}, "value": "1"},
  {"type": "line", "line": 13, "function": "main", "locals": {"result": 5}}
]
```

---

## Architecture Summary

| Language | Tracing Method | Instrumentation | Sandbox | Timeout |
|----------|---------------|-----------------|---------|---------|
| Python (Backend) | `sys.settrace()` | Runtime hook | Subprocess + restricted builtins | 2s |
| Python (Client) | `sys.settrace()` | Runtime hook | Pyodide WebAssembly | 2s |
| JavaScript | Babel AST | Code transformation | Node.js VM | 2s |
| TypeScript | Babel AST | esbuild + transformation | Node.js VM | 2s |
| Go | `go/ast` | Code transformation | Subprocess | 2s exec, 30s build |
| Java | JavaParser | Code transformation | JVM with memory limit | 2s |
| Rust | `syn` crate | Code transformation | Subprocess | 30s total |
| C++ | GDB/MI | Debugger stepping | GDB process | 5s |

---

## Adding New Languages

To add support for a new language:

1. **Create service directory**: `backend/<lang>_service/`
2. **Implement core components**:
   - Parser/Validator: Check syntax and security
   - Instrumenter (if applicable): AST transformation
   - Trace library: Event collection and serialization
   - Runner: Orchestrate compile/execute/capture
3. **Match the event format**: Ensure output matches the unified JSON format
4. **Add security measures**: Timeout, sandboxing, resource limits
5. **Write Dockerfile**: For containerized deployment
6. **Add API endpoint**: In `backend/main.py` FastAPI app
7. **Add frontend support**: Language selector and syntax highlighting

---

## Troubleshooting

### Common Issues

**Python:**
- "Imports are not allowed" - The sandbox blocks all imports for security
- Timeout - Reduce loop iterations or recursive depth

**JavaScript/TypeScript:**
- "setInterval is not supported" - Use synchronous code only
- Circular reference errors - Serialization handles these gracefully

**Go:**
- "build failed" - Check for syntax errors, ensure valid `package main`
- Compile timeout - Go compilation can be slow; first run downloads dependencies

**Java:**
- "Could not find public class" - Class name must match the pattern `public class ClassName`
- Memory errors - Heap limited to 128MB

**Rust:**
- Compile timeout - Rust compilation is slow; 30s timeout is generous
- Missing dependencies - Only `serde_json` and `lazy_static` are available

**C++:**
- "GDB not found" - Install GDB (`brew install gdb` or `apt install gdb`)
- "system() calls are not allowed" - Security validation blocks dangerous functions
- macOS GDB issues - GDB requires code signing on macOS

---

## References

- [Python sys.settrace documentation](https://docs.python.org/3/library/sys.html#sys.settrace)
- [Babel Handbook](https://github.com/jamiebuilds/babel-handbook)
- [Go AST Package](https://pkg.go.dev/go/ast)
- [JavaParser Documentation](https://javaparser.org/documentation/)
- [Syn Crate Documentation](https://docs.rs/syn/latest/syn/)
- [GDB/MI Protocol Reference](https://sourceware.org/gdb/onlinedocs/gdb/GDB_002fMI.html)
