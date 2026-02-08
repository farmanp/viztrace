"""
Sandboxed Python code execution with tracing for step-by-step visualization.

This module provides safe execution of Python code in a subprocess with:
- Subprocess isolation
- Timeout enforcement (2 second default)
- Restricted globals (whitelist of safe builtins)
- No imports allowed
- Execution tracing via sys.settrace()
"""

import ast
import json
import subprocess
import sys
import tempfile
import os
from typing import Any


SAFE_BUILTINS = {
    'print', 'range', 'len', 'enumerate', 'list', 'dict', 'set',
    'tuple', 'int', 'float', 'str', 'bool', 'min', 'max', 'sum',
    'abs', 'sorted', 'reversed', 'zip', 'map', 'filter', 'any', 'all',
    'True', 'False', 'None'
}

MAX_EVENTS = 10000


class ImportCheckVisitor(ast.NodeVisitor):
    """AST visitor that detects import statements."""

    def __init__(self):
        self.has_imports = False
        self.import_details = []

    def visit_Import(self, node: ast.Import) -> None:
        self.has_imports = True
        names = [alias.name for alias in node.names]
        self.import_details.append(f"import {', '.join(names)}")
        self.generic_visit(node)

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        self.has_imports = True
        module = node.module or ''
        names = [alias.name for alias in node.names]
        self.import_details.append(f"from {module} import {', '.join(names)}")
        self.generic_visit(node)


def validate_code(source: str) -> tuple[bool, str]:
    """
    Validate Python code for safety.

    Args:
        source: Python source code to validate

    Returns:
        Tuple of (is_valid, error_message)
    """
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return False, f"Syntax error: {e.msg} at line {e.lineno}"

    visitor = ImportCheckVisitor()
    visitor.visit(tree)

    if visitor.has_imports:
        return False, f"Imports are not allowed: {'; '.join(visitor.import_details)}"

    return True, ""


def _create_runner_script(source: str) -> str:
    """
    Create the runner script that will execute in the subprocess.

    The runner script:
    - Sets up restricted globals
    - Installs sys.settrace to capture events
    - Redirects stdout/stderr to StringIO
    - Executes the code
    - Outputs results as JSON
    """
    # Escape the source code for embedding in the script
    escaped_source = json.dumps(source)

    runner_code = f'''
import sys
import json
from io import StringIO

# The user code to execute
USER_CODE = {escaped_source}

# Maximum number of events to capture
MAX_EVENTS = {MAX_EVENTS}

# Allowed builtins
SAFE_BUILTINS_NAMES = {repr(SAFE_BUILTINS)}

# Build restricted builtins dict
import builtins as _builtins
restricted_builtins = {{}}
for name in SAFE_BUILTINS_NAMES:
    if hasattr(_builtins, name):
        restricted_builtins[name] = getattr(_builtins, name)

# Also need to add True, False, None explicitly as they're keywords
restricted_builtins['True'] = True
restricted_builtins['False'] = False
restricted_builtins['None'] = None

# Storage for trace events
events = []
event_count = [0]  # Use list to allow modification in nested function

def serialize_value(value, depth=2):
    """Convert a value to JSON-serializable format with depth limit."""
    if depth <= 0:
        return repr(value)[:50]
    if isinstance(value, dict):
        return {{str(k): serialize_value(v, depth-1) for k, v in list(value.items())[:50]}}
    if isinstance(value, (list, tuple)):
        return [serialize_value(v, depth-1) for v in list(value)[:50]]
    if isinstance(value, set):
        return [serialize_value(v, depth-1) for v in list(value)[:50]]
    if isinstance(value, (int, float, str, bool, type(None))):
        return value
    return repr(value)[:100]

def serialize_locals(f_locals):
    """Convert frame locals to JSON-serializable dict."""
    result = {{}}
    for name, value in f_locals.items():
        if name.startswith('_'):
            continue
        result[name] = serialize_value(value)
    return result

def trace_function(frame, event, arg):
    """Trace function to capture execution events."""
    if event_count[0] >= MAX_EVENTS:
        return None

    # Only trace code in the user's script (not builtins)
    code = frame.f_code
    filename = code.co_filename

    # Only trace the user code (executed via exec)
    if filename != '<user_code>':
        return trace_function

    line_no = frame.f_lineno
    func_name = code.co_name

    if event == 'line':
        events.append({{
            "type": "line",
            "line": line_no,
            "function": func_name,
            "locals": serialize_locals(frame.f_locals)
        }})
        event_count[0] += 1
    elif event == 'call':
        events.append({{
            "type": "call",
            "line": line_no,
            "function": func_name,
            "locals": serialize_locals(frame.f_locals)
        }})
        event_count[0] += 1
    elif event == 'return':
        # Convert return value to string safely
        try:
            value_str = repr(arg)
            # Truncate very long values
            if len(value_str) > 200:
                value_str = value_str[:200] + '...'
        except Exception:
            value_str = '<unrepresentable>'

        events.append({{
            "type": "return",
            "line": line_no,
            "function": func_name,
            "value": value_str,
            "locals": serialize_locals(frame.f_locals)
        }})
        event_count[0] += 1

    return trace_function

# Capture stdout and stderr
stdout_capture = StringIO()
stderr_capture = StringIO()

result = {{
    "stdout": "",
    "stderr": "",
    "events": [],
    "terminated": False,
    "reason": None
}}

try:
    # Redirect stdout/stderr
    old_stdout = sys.stdout
    old_stderr = sys.stderr
    sys.stdout = stdout_capture
    sys.stderr = stderr_capture

    # Compile the code
    compiled = compile(USER_CODE, '<user_code>', 'exec')

    # Set up restricted globals
    restricted_globals = {{"__builtins__": restricted_builtins}}

    # Install trace function
    sys.settrace(trace_function)

    try:
        exec(compiled, restricted_globals)
    finally:
        sys.settrace(None)

    result["events"] = events

except Exception as e:
    result["terminated"] = True
    result["reason"] = f"{{type(e).__name__}}: {{str(e)}}"
    result["events"] = events

finally:
    # Restore stdout/stderr
    sys.stdout = old_stdout
    sys.stderr = old_stderr

    result["stdout"] = stdout_capture.getvalue()
    result["stderr"] = stderr_capture.getvalue()

# Output result as JSON
print(json.dumps(result))
'''

    return runner_code


def execute_safely(source: str, timeout: float = 2.0) -> dict:
    """
    Execute Python code safely with tracing.

    The code is executed in a separate subprocess with:
    - Restricted builtins (only safe operations)
    - No imports allowed
    - Timeout enforcement
    - Execution tracing for step-by-step visualization

    Args:
        source: Python source code to execute
        timeout: Maximum execution time in seconds (default 2.0)

    Returns:
        Dictionary with:
            - stdout: Captured standard output
            - stderr: Captured standard error
            - events: List of trace events (line, call, return)
            - terminated: Whether execution was terminated early
            - reason: Reason for termination if terminated
    """
    # Default result structure
    result = {
        "stdout": "",
        "stderr": "",
        "events": [],
        "terminated": False,
        "reason": None
    }

    # Validate the code first
    is_valid, error_msg = validate_code(source)
    if not is_valid:
        result["terminated"] = True
        result["reason"] = error_msg
        return result

    # Create the runner script
    runner_script = _create_runner_script(source)

    # Write runner script to a temporary file
    try:
        with tempfile.NamedTemporaryFile(
            mode='w',
            suffix='.py',
            delete=False
        ) as f:
            f.write(runner_script)
            temp_script_path = f.name

        # Execute in subprocess
        try:
            proc = subprocess.run(
                [sys.executable, temp_script_path],
                capture_output=True,
                text=True,
                timeout=timeout
            )

            # Parse the JSON output from stdout
            if proc.stdout:
                try:
                    result = json.loads(proc.stdout)
                except json.JSONDecodeError:
                    result["terminated"] = True
                    result["reason"] = "Failed to parse execution result"
                    result["stderr"] = proc.stderr
            else:
                result["terminated"] = True
                result["reason"] = "No output from execution"
                result["stderr"] = proc.stderr

        except subprocess.TimeoutExpired:
            result["terminated"] = True
            result["reason"] = f"Execution timed out after {timeout} seconds"

    finally:
        # Clean up temporary file
        try:
            os.unlink(temp_script_path)
        except (OSError, NameError):
            pass

    return result


if __name__ == "__main__":
    # Example usage and testing
    test_code = '''
def fibonacci(n):
    if n <= 1:
        return n
    return fibonacci(n - 1) + fibonacci(n - 2)

result = fibonacci(5)
print(f"Fibonacci(5) = {result}")
'''

    print("Testing safe execution...")
    result = execute_safely(test_code)
    print(f"stdout: {result['stdout']}")
    print(f"stderr: {result['stderr']}")
    print(f"terminated: {result['terminated']}")
    print(f"reason: {result['reason']}")
    print(f"events count: {len(result['events'])}")
    print("\nFirst 10 events:")
    for event in result['events'][:10]:
        print(f"  {event}")
