"""
JavaScript/TypeScript analysis service client.
Communicates with the Node.js parser service for JS/TS code analysis.
"""

import httpx
import os
from typing import Optional

# Node.js service URL (configurable via environment variable)
JS_SERVICE_URL = os.environ.get("JS_SERVICE_URL", "http://localhost:3001")


class JSServiceError(Exception):
    """Exception raised when JS service communication fails."""
    pass


async def check_health() -> bool:
    """Check if the JS service is running."""
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(f"{JS_SERVICE_URL}/health", timeout=2.0)
            return response.status_code == 200
    except Exception:
        return False


async def parse_js(code: str, typescript: bool = False) -> dict:
    """
    Parse JavaScript/TypeScript code and return the AST.

    Args:
        code: Source code to parse
        typescript: Whether to parse as TypeScript

    Returns:
        dict with 'success', 'ast' or 'error' keys
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{JS_SERVICE_URL}/parse",
                json={"code": code, "typescript": typescript},
                timeout=10.0
            )
            return response.json()
    except httpx.ConnectError:
        raise JSServiceError("JS service is not running. Start it with: cd backend/js_service && npm start")
    except httpx.TimeoutException:
        raise JSServiceError("JS service timed out")
    except Exception as e:
        raise JSServiceError(f"JS service error: {str(e)}")


async def analyze_js(code: str, typescript: bool = False) -> dict:
    """
    Full JavaScript/TypeScript analysis: AST graph, call graph, complexity.

    Args:
        code: Source code to analyze
        typescript: Whether to parse as TypeScript

    Returns:
        dict with 'success', 'ast', 'callGraph', 'complexity' or 'error' keys
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{JS_SERVICE_URL}/analyze",
                json={"code": code, "typescript": typescript},
                timeout=10.0
            )
            return response.json()
    except httpx.ConnectError:
        raise JSServiceError("JS service is not running. Start it with: cd backend/js_service && npm start")
    except httpx.TimeoutException:
        raise JSServiceError("JS service timed out")
    except Exception as e:
        raise JSServiceError(f"JS service error: {str(e)}")


async def run_js(code: str, timeout: int = 2000) -> dict:
    """
    Execute JavaScript code with tracing.

    Args:
        code: Source code to execute
        timeout: Execution timeout in milliseconds

    Returns:
        dict with execution results including events, stdout, stderr
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{JS_SERVICE_URL}/run",
                json={"code": code, "timeout": timeout},
                timeout=max(timeout / 1000 + 5, 10.0)  # Add buffer to HTTP timeout
            )
            return response.json()
    except httpx.ConnectError:
        raise JSServiceError("JS service is not running. Start it with: cd backend/js_service && npm start")
    except httpx.TimeoutException:
        raise JSServiceError("JS service timed out")
    except Exception as e:
        raise JSServiceError(f"JS service error: {str(e)}")


async def instrument_js(code: str) -> dict:
    """
    Instrument JavaScript code for tracing (for debugging).

    Args:
        code: Source code to instrument

    Returns:
        dict with 'success', 'code' (instrumented) or 'error' keys
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{JS_SERVICE_URL}/instrument",
                json={"code": code},
                timeout=10.0
            )
            return response.json()
    except httpx.ConnectError:
        raise JSServiceError("JS service is not running. Start it with: cd backend/js_service && npm start")
    except httpx.TimeoutException:
        raise JSServiceError("JS service timed out")
    except Exception as e:
        raise JSServiceError(f"JS service error: {str(e)}")


async def run_ts(code: str, timeout: int = 2000) -> dict:
    """
    Execute TypeScript code with tracing (transpiles to JS first).

    Args:
        code: TypeScript source code to execute
        timeout: Execution timeout in milliseconds

    Returns:
        dict with execution results including events, stdout, stderr
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{JS_SERVICE_URL}/run-ts",
                json={"code": code, "timeout": timeout},
                timeout=max(timeout / 1000 + 5, 10.0)  # Add buffer to HTTP timeout
            )
            return response.json()
    except httpx.ConnectError:
        raise JSServiceError("JS service is not running. Start it with: cd backend/js_service && npm start")
    except httpx.TimeoutException:
        raise JSServiceError("JS service timed out")
    except Exception as e:
        raise JSServiceError(f"JS service error: {str(e)}")
