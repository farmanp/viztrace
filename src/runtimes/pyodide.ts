/**
 * Pyodide runtime for client-side Python execution.
 *
 * This module provides browser-based Python execution using Pyodide,
 * eliminating the need for a backend server for code execution.
 */

import type { RunResponse } from '../types';

// Pyodide CDN URL
const PYODIDE_CDN_URL = 'https://cdn.jsdelivr.net/pyodide/v0.25.0/full/';

// Type definition for Pyodide
interface PyodideInterface {
  runPythonAsync(code: string): Promise<unknown>;
  runPython(code: string): unknown;
  globals: {
    get(key: string): unknown;
    set(key: string, value: unknown): void;
  };
  loadPackagesFromImports(code: string): Promise<void>;
}

// Module state
let pyodide: PyodideInterface | null = null;
let isInitializing = false;
let initPromise: Promise<void> | null = null;

// Maximum events to prevent memory issues
const MAX_EVENTS = 10000;

// Timeout duration in milliseconds
const EXECUTION_TIMEOUT = 2000;

/**
 * Python code for tracing execution.
 * This code sets up sys.settrace() to capture line, call, and return events,
 * serializes local variables at each step, and handles stdout/stderr capture.
 */
const TRACE_SETUP_CODE = `
import sys
import json
from io import StringIO

# Storage for trace events
_trace_events = []
_event_count = [0]
_max_events = ${MAX_EVENTS}
_seen_objects = set()

def _serialize_value(value, depth=2, seen=None):
    """Convert a value to JSON-serializable format with depth limit and circular reference handling."""
    if seen is None:
        seen = set()

    # Check depth limit
    if depth <= 0:
        return repr(value)[:50]

    # Handle circular references
    obj_id = id(value)
    if obj_id in seen:
        return "<circular reference>"

    # Primitive types
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        # Handle special float values
        if isinstance(value, float):
            if value != value:  # NaN check
                return "NaN"
            if value == float('inf'):
                return "Infinity"
            if value == float('-inf'):
                return "-Infinity"
        return value
    if isinstance(value, str):
        # Truncate long strings
        if len(value) > 200:
            return value[:200] + "..."
        return value

    # Add to seen set for mutable objects
    if isinstance(value, (dict, list, set, tuple)):
        seen = seen | {obj_id}

    # Dictionary
    if isinstance(value, dict):
        result = {}
        for i, (k, v) in enumerate(value.items()):
            if i >= 50:  # Limit items
                result["..."] = f"({len(value) - 50} more items)"
                break
            key_str = str(k) if not isinstance(k, str) else k
            result[key_str] = _serialize_value(v, depth - 1, seen)
        return result

    # List
    if isinstance(value, list):
        if len(value) > 50:
            serialized = [_serialize_value(v, depth - 1, seen) for v in value[:50]]
            serialized.append(f"... ({len(value) - 50} more items)")
            return serialized
        return [_serialize_value(v, depth - 1, seen) for v in value]

    # Tuple
    if isinstance(value, tuple):
        if len(value) > 50:
            serialized = [_serialize_value(v, depth - 1, seen) for v in value[:50]]
            serialized.append(f"... ({len(value) - 50} more items)")
            return {"__tuple__": serialized}
        return {"__tuple__": [_serialize_value(v, depth - 1, seen) for v in value]}

    # Set
    if isinstance(value, set):
        items = list(value)[:50]
        serialized = [_serialize_value(v, depth - 1, seen) for v in items]
        if len(value) > 50:
            serialized.append(f"... ({len(value) - 50} more items)")
        return {"__set__": serialized}

    # Function
    if callable(value):
        try:
            return f"<function {value.__name__}>"
        except AttributeError:
            return "<callable>"

    # Class type
    if isinstance(value, type):
        return f"<class {value.__name__}>"

    # Objects with __dict__
    if hasattr(value, '__dict__'):
        try:
            class_name = type(value).__name__
            attrs = {}
            for k, v in list(vars(value).items())[:20]:
                if not k.startswith('_'):
                    attrs[k] = _serialize_value(v, depth - 1, seen)
            return {"__class__": class_name, **attrs}
        except Exception:
            pass

    # Fallback to repr
    try:
        r = repr(value)
        if len(r) > 100:
            return r[:100] + "..."
        return r
    except Exception:
        return "<unrepresentable>"

def _serialize_locals(f_locals):
    """Convert frame locals to JSON-serializable dict."""
    result = {}
    for name, value in f_locals.items():
        # Skip private variables and module-level items
        if name.startswith('_'):
            continue
        if isinstance(value, type(sys)):  # Skip modules
            continue
        result[name] = _serialize_value(value)
    return result

def _trace_function(frame, event, arg):
    """Trace function to capture execution events."""
    global _trace_events, _event_count

    if _event_count[0] >= _max_events:
        return None

    # Only trace code in the user's script
    code = frame.f_code
    filename = code.co_filename

    # Only trace user code (executed via exec with '<user_code>' filename)
    if filename != '<user_code>':
        return _trace_function

    line_no = frame.f_lineno
    func_name = code.co_name

    if event == 'line':
        _trace_events.append({
            "type": "line",
            "line": line_no,
            "function": func_name,
            "locals": _serialize_locals(frame.f_locals)
        })
        _event_count[0] += 1
    elif event == 'call':
        _trace_events.append({
            "type": "call",
            "line": line_no,
            "function": func_name,
            "locals": _serialize_locals(frame.f_locals)
        })
        _event_count[0] += 1
    elif event == 'return':
        # Convert return value to string safely
        try:
            value_str = repr(arg)
            if len(value_str) > 200:
                value_str = value_str[:200] + '...'
        except Exception:
            value_str = '<unrepresentable>'

        _trace_events.append({
            "type": "return",
            "line": line_no,
            "function": func_name,
            "value": value_str,
            "locals": _serialize_locals(frame.f_locals)
        })
        _event_count[0] += 1

    return _trace_function

def _run_user_code(user_code):
    """Execute user code with tracing and return results."""
    global _trace_events, _event_count

    # Reset state
    _trace_events = []
    _event_count = [0]

    # Capture stdout/stderr
    stdout_capture = StringIO()
    stderr_capture = StringIO()
    old_stdout = sys.stdout
    old_stderr = sys.stderr

    result = {
        "stdout": "",
        "stderr": "",
        "events": [],
        "terminated": False,
        "reason": None
    }

    # Allowed builtins for sandboxed execution
    safe_builtins = {
        'print': print,
        'range': range,
        'len': len,
        'enumerate': enumerate,
        'list': list,
        'dict': dict,
        'set': set,
        'tuple': tuple,
        'int': int,
        'float': float,
        'str': str,
        'bool': bool,
        'min': min,
        'max': max,
        'sum': sum,
        'abs': abs,
        'sorted': sorted,
        'reversed': reversed,
        'zip': zip,
        'map': map,
        'filter': filter,
        'any': any,
        'all': all,
        'True': True,
        'False': False,
        'None': None,
        'isinstance': isinstance,
        'type': type,
        'repr': repr,
        'ord': ord,
        'chr': chr,
        'round': round,
        'pow': pow,
        'divmod': divmod,
        'hex': hex,
        'bin': bin,
        'oct': oct,
        'hash': hash,
        'id': id,
        'input': lambda *args: '',  # Stub for input
        'open': None,  # Disabled
        '__import__': None,  # Disabled
    }

    try:
        # Redirect stdout/stderr
        sys.stdout = stdout_capture
        sys.stderr = stderr_capture

        # Compile the code
        compiled = compile(user_code, '<user_code>', 'exec')

        # Set up restricted globals
        restricted_globals = {"__builtins__": safe_builtins}

        # Install trace function
        sys.settrace(_trace_function)

        try:
            exec(compiled, restricted_globals)
        finally:
            sys.settrace(None)

        result["events"] = _trace_events

    except SyntaxError as e:
        result["terminated"] = True
        result["reason"] = f"SyntaxError: {e.msg} at line {e.lineno}"
        result["events"] = _trace_events

    except Exception as e:
        result["terminated"] = True
        result["reason"] = f"{type(e).__name__}: {str(e)}"
        result["events"] = _trace_events

    finally:
        # Restore stdout/stderr
        sys.stdout = old_stdout
        sys.stderr = old_stderr

        result["stdout"] = stdout_capture.getvalue()
        result["stderr"] = stderr_capture.getvalue()

    return json.dumps(result)
`;

/**
 * Check if Pyodide is loaded and ready.
 */
export function isPyodideReady(): boolean {
  return pyodide !== null;
}

/**
 * Check if Pyodide is currently being initialized.
 */
export function isPyodideInitializing(): boolean {
  return isInitializing;
}

/**
 * Load the Pyodide script from CDN.
 */
async function loadPyodideScript(): Promise<void> {
  // Check if script is already loaded
  if ((window as unknown as { loadPyodide?: unknown }).loadPyodide) {
    return;
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${PYODIDE_CDN_URL}pyodide.js`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Pyodide script from CDN'));
    document.head.appendChild(script);
  });
}

/**
 * Initialize Pyodide runtime.
 * This function is lazy and will only load Pyodide on first call.
 * Subsequent calls return the cached instance.
 */
export async function initPyodide(): Promise<void> {
  // Already initialized
  if (pyodide !== null) {
    return;
  }

  // Currently initializing - wait for existing promise
  if (isInitializing && initPromise) {
    return initPromise;
  }

  isInitializing = true;

  initPromise = (async () => {
    try {
      // Load the Pyodide script
      await loadPyodideScript();

      // Get the loadPyodide function from window
      const loadPyodide = (window as unknown as {
        loadPyodide: (config: { indexURL: string }) => Promise<PyodideInterface>;
      }).loadPyodide;

      if (!loadPyodide) {
        throw new Error('loadPyodide function not available');
      }

      // Initialize Pyodide
      pyodide = await loadPyodide({
        indexURL: PYODIDE_CDN_URL,
      });

      // Set up the trace infrastructure
      await pyodide.runPythonAsync(TRACE_SETUP_CODE);

      console.log('Pyodide initialized successfully');
    } catch (error) {
      pyodide = null;
      throw error;
    } finally {
      isInitializing = false;
    }
  })();

  return initPromise;
}

/**
 * Run Python code in the browser using Pyodide.
 * Returns trace events in the same format as the backend.
 *
 * @param code - Python source code to execute
 * @returns Promise<RunResponse> - Execution results with trace events
 */
export async function runPythonClient(code: string): Promise<RunResponse> {
  // Default result structure
  const defaultResult: RunResponse = {
    stdout: '',
    stderr: '',
    events: [],
    terminated: false,
    reason: null,
  };

  // Validate input
  if (!code || typeof code !== 'string') {
    return {
      ...defaultResult,
      terminated: true,
      reason: 'No code provided',
    };
  }

  // Check for import statements (simple validation)
  const importRegex = /^\s*(import\s+\w+|from\s+\w+\s+import)/m;
  if (importRegex.test(code)) {
    return {
      ...defaultResult,
      terminated: true,
      reason: 'Imports are not allowed for security reasons',
    };
  }

  try {
    // Initialize Pyodide if not already done
    await initPyodide();

    if (!pyodide) {
      throw new Error('Pyodide failed to initialize');
    }

    // Escape the code for embedding in Python string
    const escapedCode = JSON.stringify(code);

    // Create the execution code with timeout handling
    const executionCode = `_run_user_code(${escapedCode})`;

    // Execute with timeout
    const resultPromise = pyodide.runPythonAsync(executionCode);

    // Create timeout promise
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Execution timed out after ${EXECUTION_TIMEOUT / 1000} seconds`));
      }, EXECUTION_TIMEOUT);
    });

    // Race between execution and timeout
    const resultJson = (await Promise.race([resultPromise, timeoutPromise])) as string;

    // Parse the result
    const result = JSON.parse(resultJson) as RunResponse;

    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    // Check if it's a timeout error
    if (errorMessage.includes('timed out')) {
      return {
        ...defaultResult,
        terminated: true,
        reason: errorMessage,
      };
    }

    // Check for Python errors
    if (errorMessage.includes('PythonError')) {
      return {
        ...defaultResult,
        terminated: true,
        reason: errorMessage.replace('PythonError: ', ''),
      };
    }

    return {
      ...defaultResult,
      terminated: true,
      reason: `Execution error: ${errorMessage}`,
    };
  }
}

/**
 * Clean up Pyodide resources.
 * Note: Pyodide doesn't have a built-in cleanup method,
 * but we can reset internal state.
 */
export function cleanupPyodide(): void {
  // Reset trace state in Python
  if (pyodide) {
    try {
      pyodide.runPython(`
_trace_events = []
_event_count = [0]
`);
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Get the current Pyodide loading status.
 */
export function getPyodideStatus(): {
  loaded: boolean;
  loading: boolean;
} {
  return {
    loaded: pyodide !== null,
    loading: isInitializing,
  };
}
