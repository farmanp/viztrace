from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import List, Optional, Any
import ast
import re

from analysis import parse_to_graph, build_call_graph, analyze_complexity
from runtime import execute_safely
from repo import git_ops

# Optional JS service - only needed for JavaScript/TypeScript mode
try:
    from analysis.js_service import analyze_js, run_js, run_ts, JSServiceError
    JS_SERVICE_AVAILABLE = True
except ImportError:
    JS_SERVICE_AVAILABLE = False
    class JSServiceError(Exception):
        pass

# Optional C++ service - uses GDB/MI for step-through debugging
try:
    from cpp_service import run_cpp, CppServiceError
    CPP_SERVICE_AVAILABLE = True
except ImportError:
    CPP_SERVICE_AVAILABLE = False
    class CppServiceError(Exception):
        pass

# Optional Go service - only needed for Go mode
try:
    from analysis.go_service import run_go, GoServiceError
    GO_SERVICE_AVAILABLE = True
except ImportError:
    GO_SERVICE_AVAILABLE = False
    class GoServiceError(Exception):
        pass

# Optional Java service - only needed for Java mode
try:
    from java_service import run_java, JavaServiceError
    JAVA_SERVICE_AVAILABLE = True
except ImportError:
    JAVA_SERVICE_AVAILABLE = False
    class JavaServiceError(Exception):
        pass

# Optional Rust service - only needed for Rust mode
try:
    from rust_service import run_rust, RustServiceError, is_available as rust_is_available
    RUST_SERVICE_AVAILABLE = rust_is_available()
except ImportError:
    RUST_SERVICE_AVAILABLE = False
    class RustServiceError(Exception):
        pass

app = FastAPI(title="Python Code Visualizer")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Define request/response models

class AnalyzeRequest(BaseModel):
    code: str

class Node(BaseModel):
    id: str
    type: str
    label: str
    line: int
    column: int
    start_offset: Optional[int] = None
    end_offset: Optional[int] = None

class Edge(BaseModel):
    source: str
    target: str
    type: str
    line: Optional[int] = None
    isRecursive: Optional[bool] = None

class Complexity(BaseModel):
    complexity: str
    confidence: str
    assumptions: List[str]
    reasoning: str

class AnalyzeResponse(BaseModel):
    ast: dict
    callGraph: dict
    complexity: Complexity

class RunRequest(BaseModel):
    code: str

class FormatRequest(BaseModel):
    code: str

class FormatResponse(BaseModel):
    code: str
    success: bool
    error: Optional[str] = None

class TraceEvent(BaseModel):
    type: str
    line: int
    function: Optional[str] = None
    value: Optional[str] = None

class RunResponse(BaseModel):
    stdout: str
    stderr: str
    events: List[dict]
    terminated: bool
    reason: Optional[str] = None


@app.post("/analyze", response_model=AnalyzeResponse)
async def analyze(request: AnalyzeRequest):
    """
    Analyze Python code and return AST, call graph, and complexity analysis.
    """
    try:
        # Parse code to AST graph representation
        ast_graph = parse_to_graph(request.code)

        # Build call graph from the code
        call_graph = build_call_graph(request.code)

        # Analyze time/space complexity
        complexity_result = analyze_complexity(request.code)

        # Construct complexity response
        complexity = Complexity(
            complexity=complexity_result.get("complexity", "Unknown"),
            confidence=complexity_result.get("confidence", "low"),
            assumptions=complexity_result.get("assumptions", []),
            reasoning=complexity_result.get("reasoning", "")
        )

        return AnalyzeResponse(
            ast=ast_graph,
            callGraph=call_graph,
            complexity=complexity
        )
    except SyntaxError as e:
        raise HTTPException(
            status_code=400,
            detail=f"Syntax error in code: {str(e)}"
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Analysis failed: {str(e)}"
        )


@app.post("/run", response_model=RunResponse)
async def run(request: RunRequest):
    """
    Execute Python code safely and return execution trace.
    """
    try:
        # Execute code in sandboxed environment
        result = execute_safely(request.code)

        return RunResponse(
            stdout=result.get("stdout", ""),
            stderr=result.get("stderr", ""),
            events=result.get("events", []),
            terminated=result.get("terminated", False),
            reason=result.get("reason")
        )
    except SyntaxError as e:
        return RunResponse(
            stdout="",
            stderr=f"Syntax error: {str(e)}",
            events=[],
            terminated=True,
            reason="syntax_error"
        )
    except Exception as e:
        return RunResponse(
            stdout="",
            stderr=f"Execution failed: {str(e)}",
            events=[],
            terminated=True,
            reason="execution_error"
        )


def format_python_code(code: str) -> str:
    """
    Format Python code with consistent indentation.
    Normalizes mixed tabs/spaces and fixes common paste issues.
    """
    lines = code.split('\n')
    formatted_lines = []

    # First pass: normalize whitespace
    for line in lines:
        # Replace tabs with 4 spaces
        line = line.replace('\t', '    ')
        formatted_lines.append(line)

    # Second pass: detect and normalize indentation
    result_lines = []
    min_indent = float('inf')
    non_empty_lines = [l for l in formatted_lines if l.strip()]

    if non_empty_lines:
        for line in non_empty_lines:
            spaces = len(line) - len(line.lstrip())
            if spaces < min_indent:
                min_indent = spaces

        if min_indent == float('inf'):
            min_indent = 0

        # Remove common leading whitespace
        for line in formatted_lines:
            if line.strip():
                result_lines.append(line[min_indent:] if len(line) >= min_indent else line)
            else:
                result_lines.append('')
    else:
        result_lines = formatted_lines

    # Remove trailing empty lines but keep one newline at end
    while result_lines and not result_lines[-1].strip():
        result_lines.pop()

    return '\n'.join(result_lines)


@app.post("/format", response_model=FormatResponse)
async def format_code(request: FormatRequest):
    """
    Format Python code with consistent indentation.
    """
    try:
        # First validate that it's valid Python
        ast.parse(request.code)

        # Format the code
        formatted = format_python_code(request.code)

        return FormatResponse(
            code=formatted,
            success=True
        )
    except SyntaxError as e:
        # Still try to format even with syntax errors
        try:
            formatted = format_python_code(request.code)
            return FormatResponse(
                code=formatted,
                success=True,
                error=f"Warning: Code has syntax error at line {e.lineno}: {e.msg}"
            )
        except Exception:
            return FormatResponse(
                code=request.code,
                success=False,
                error=f"Syntax error: {str(e)}"
            )
    except Exception as e:
        return FormatResponse(
            code=request.code,
            success=False,
            error=f"Format failed: {str(e)}"
        )


# ============================================================================
# JavaScript/TypeScript Analysis Endpoints
# ============================================================================

class JSAnalyzeRequest(BaseModel):
    code: str
    typescript: bool = False

class JSRunRequest(BaseModel):
    code: str
    timeout: int = 2000


@app.post("/analyze-js")
async def analyze_javascript(request: JSAnalyzeRequest):
    """
    Analyze JavaScript/TypeScript code and return AST, call graph, and complexity.
    Requires the Node.js service to be running (cd backend/js_service && npm start).
    """
    if not JS_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="JS service not available. Install httpx: pip install httpx"
        )
    try:
        result = await analyze_js(request.code, request.typescript)

        if not result.get("success"):
            error = result.get("error", {})
            raise HTTPException(
                status_code=400,
                detail=f"Parse error: {error.get('message', 'Unknown error')}"
            )

        return {
            "ast": result.get("ast", {"nodes": [], "edges": []}),
            "callGraph": result.get("callGraph", {"nodes": [], "edges": []}),
            "complexity": {
                "complexity": result.get("complexity", {}).get("complexity", "Unknown"),
                "confidence": result.get("complexity", {}).get("confidence", "low"),
                "assumptions": result.get("complexity", {}).get("assumptions", []),
                "reasoning": result.get("complexity", {}).get("reasoning", "")
            }
        }
    except JSServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Analysis failed: {str(e)}")


@app.post("/run-js")
async def run_javascript(request: JSRunRequest):
    """
    Execute JavaScript code safely with tracing.
    Requires the Node.js service to be running (cd backend/js_service && npm start).
    """
    if not JS_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="JS service not available. Install httpx: pip install httpx"
        )
    try:
        result = await run_js(request.code, request.timeout)

        return {
            "stdout": result.get("stdout", ""),
            "stderr": result.get("stderr", ""),
            "events": result.get("events", []),
            "terminated": result.get("terminated", False),
            "reason": result.get("reason")
        }
    except JSServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"Execution failed: {str(e)}",
            "events": [],
            "terminated": True,
            "reason": "execution_error"
        }


class TSRunRequest(BaseModel):
    code: str
    timeout: int = 2000


@app.post("/run-ts")
async def run_typescript(request: TSRunRequest):
    """
    Execute TypeScript code safely with tracing.
    Transpiles to JavaScript first, then runs with tracing.
    Requires the Node.js service to be running (cd backend/js_service && npm start).
    """
    if not JS_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="JS service not available. Install httpx: pip install httpx"
        )
    try:
        result = await run_ts(request.code, request.timeout)

        return {
            "stdout": result.get("stdout", ""),
            "stderr": result.get("stderr", ""),
            "events": result.get("events", []),
            "terminated": result.get("terminated", False),
            "reason": result.get("reason")
        }
    except JSServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"Execution failed: {str(e)}",
            "events": [],
            "terminated": True,
            "reason": "execution_error"
        }


# ============================================================================
# Repository Code Review Endpoints
# ============================================================================

class RepoOpenRequest(BaseModel):
    path: str

class RepoOpenResponse(BaseModel):
    head_sha: str
    default_branch: str

class RepoRefsRequest(BaseModel):
    repo_path: str

class RefInfo(BaseModel):
    name: str
    sha: str

class CommitInfo(BaseModel):
    sha: str
    message: str
    author: str
    date: str

class RepoRefsResponse(BaseModel):
    branches: List[RefInfo]
    commits: List[CommitInfo]

class SessionRequest(BaseModel):
    repo_path: str
    base_ref: str
    head_ref: str

class SessionResponse(BaseModel):
    session_id: str
    base_sha: str
    head_sha: str
    base_worktree: str
    head_worktree: str

class CleanupRequest(BaseModel):
    session_id: str

class CleanupResponse(BaseModel):
    status: str


@app.post("/repo/open", response_model=RepoOpenResponse)
async def repo_open(request: RepoOpenRequest):
    """Validate and open a git repository."""
    try:
        is_valid, error = git_ops.validate_repo(request.path)
        if not is_valid:
            raise HTTPException(status_code=400, detail=error)
        
        info = git_ops.get_repo_info(request.path)
        return RepoOpenResponse(**info)
    except git_ops.GitError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to open repo: {str(e)}")


@app.post("/repo/refs", response_model=RepoRefsResponse)
async def repo_refs(request: RepoRefsRequest):
    """List branches and recent commits."""
    try:
        refs = git_ops.list_refs(request.repo_path, limit=50)
        return RepoRefsResponse(
            branches=[RefInfo(**b) for b in refs["branches"]],
            commits=[CommitInfo(**c) for c in refs["commits"]]
        )
    except git_ops.GitError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list refs: {str(e)}")


@app.post("/repo/session", response_model=SessionResponse)
async def repo_session(request: SessionRequest):
    """Create a review session with worktrees for base and head refs."""
    try:
        session = git_ops.create_session_worktrees(
            request.repo_path,
            request.base_ref,
            request.head_ref
        )
        return SessionResponse(**session)
    except git_ops.GitError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create session: {str(e)}")


@app.get("/repo/file")
async def repo_file(session_id: str, side: str, path: str):
    """Get file content from a worktree."""
    try:
        content = git_ops.get_file_content(session_id, side, path)
        return {"content": content}
    except git_ops.GitError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to read file: {str(e)}")


@app.post("/repo/cleanup")
async def cleanup_session_endpoint(session_id: str):
    """Cleanup session worktrees."""
    try:
        success = git_ops.cleanup_session(session_id)
        if not success:
            raise HTTPException(status_code=404, detail="Session not found")
        return {"status": "cleaned"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Cleanup failed: {str(e)}")


@app.get("/repo/changes")
async def get_changes_endpoint(session_id: str):
    """
    Get changed files and symbols for a session.
    
    Returns Python files with their changed functions/classes.
    """
    try:
        changes = git_ops.get_changed_symbols(session_id)
        return changes
    except git_ops.GitError as e:
        raise HTTPException(status_code=400, detail=str(e))


# ============================================================================
# Go Execution Endpoints
# ============================================================================

class GoRunRequest(BaseModel):
    code: str
    timeout: int = 2000


@app.post("/run-go")
async def run_golang(request: GoRunRequest):
    """
    Execute Go code safely with tracing.
    Requires the Go service to be running (cd backend/go_service && go run . --http).
    """
    if not GO_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="Go service not available. Install httpx: pip install httpx"
        )
    try:
        result = await run_go(request.code, request.timeout)

        return {
            "stdout": result.get("stdout", ""),
            "stderr": result.get("stderr", ""),
            "events": result.get("events", []),
            "terminated": result.get("terminated", False),
            "reason": result.get("reason")
        }
    except GoServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"Execution failed: {str(e)}",
            "events": [],
            "terminated": True,
            "reason": "execution_error"
        }


# ============================================================================
# C++ Execution Endpoints (GDB/MI based)
# ============================================================================

class CppRunRequest(BaseModel):
    code: str
    timeout: float = 5.0


@app.post("/run-cpp")
async def run_cpp_code(request: CppRunRequest):
    """
    Execute C++ code safely with GDB/MI tracing.

    Uses GDB Machine Interface for step-through debugging, enabling
    detailed variable inspection at each step.

    Requirements:
    - g++ compiler (for compilation)
    - gdb (for debugging)

    The code is compiled with debug symbols (-g -O0) and executed
    under GDB control for step-by-step tracing.
    """
    if not CPP_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="C++ service not available. Ensure cpp_service module is properly installed."
        )
    try:
        result = await run_cpp(request.code, request.timeout)

        return {
            "stdout": result.get("stdout", ""),
            "stderr": result.get("stderr", ""),
            "events": result.get("events", []),
            "terminated": result.get("terminated", False),
            "reason": result.get("reason")
        }
    except CppServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"Execution failed: {str(e)}",
            "events": [],
            "terminated": True,
            "reason": "execution_error"
        }


# ============================================================================
# Java Execution Endpoints
# ============================================================================

class JavaRunRequest(BaseModel):
    code: str
    timeout: int = 2000


@app.post("/run-java")
async def run_java_code(request: JavaRunRequest):
    """
    Execute Java code safely with AST instrumentation tracing.

    Uses JavaParser for AST transformation to inject tracing calls.
    The code is instrumented, compiled with javac, and executed with
    timeout protection.

    Requirements:
    - JDK 11 or later (for javac and java)
    - JavaParser library (downloaded by build.sh)

    Run `backend/java_service/build.sh` to set up the service.
    """
    if not JAVA_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="Java service not available. Run backend/java_service/build.sh to set up."
        )
    try:
        result = await run_java(request.code, request.timeout)

        return {
            "stdout": result.get("stdout", ""),
            "stderr": result.get("stderr", ""),
            "events": result.get("events", []),
            "terminated": result.get("terminated", False),
            "reason": result.get("reason")
        }
    except JavaServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"Execution failed: {str(e)}",
            "events": [],
            "terminated": True,
            "reason": "execution_error"
        }


# ============================================================================
# Rust Execution Endpoints
# ============================================================================

class RustRunRequest(BaseModel):
    code: str
    timeout: int = 30000  # Rust compile can be slow, default 30 seconds


@app.post("/run-rust")
async def run_rust_code(request: RustRunRequest):
    """
    Execute Rust code safely with AST macro injection tracing.

    Uses the syn crate for AST transformation to inject tracing calls.
    The code is instrumented, compiled with cargo, and executed with
    timeout protection.

    Requirements:
    - Rust toolchain (cargo, rustc)
    - The rust_tracer binary (built from backend/rust_service)

    Run `cd backend/rust_service && cargo build --release` to set up the service.
    """
    if not RUST_SERVICE_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="Rust service not available. Ensure Rust is installed and run: cd backend/rust_service && cargo build --release"
        )
    try:
        result = await run_rust(request.code, request.timeout)

        return {
            "stdout": result.get("stdout", ""),
            "stderr": result.get("stderr", ""),
            "events": result.get("events", []),
            "terminated": result.get("terminated", False),
            "reason": result.get("reason")
        }
    except RustServiceError as e:
        raise HTTPException(status_code=503, detail=str(e))
    except Exception as e:
        return {
            "stdout": "",
            "stderr": f"Execution failed: {str(e)}",
            "events": [],
            "terminated": True,
            "reason": "execution_error"
        }
