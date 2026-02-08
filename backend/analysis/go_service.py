"""
Go execution service client.
Communicates with the Go runner service for Go code execution with tracing.
"""

import httpx
import os
from typing import Optional

# Go service URL (configurable via environment variable)
GO_SERVICE_URL = os.environ.get("GO_SERVICE_URL", "http://localhost:8001")


class GoServiceError(Exception):
    """Exception raised when Go service communication fails."""
    pass


async def check_health() -> bool:
    """Check if the Go service is running."""
    try:
        async with httpx.AsyncClient() as client:
            response = await client.get(f"{GO_SERVICE_URL}/health", timeout=2.0)
            return response.status_code == 200
    except Exception:
        return False


async def run_go(code: str, timeout: int = 2000) -> dict:
    """
    Execute Go code with tracing.

    Args:
        code: Go source code to execute
        timeout: Execution timeout in milliseconds

    Returns:
        dict with execution results including events, stdout, stderr
    """
    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{GO_SERVICE_URL}/run",
                json={"code": code, "timeout": timeout},
                timeout=max(timeout / 1000 + 5, 10.0)  # Add buffer to HTTP timeout
            )
            return response.json()
    except httpx.ConnectError:
        raise GoServiceError("Go service is not running. Start it with: cd backend/go_service && go run . --http")
    except httpx.TimeoutException:
        raise GoServiceError("Go service timed out")
    except Exception as e:
        raise GoServiceError(f"Go service error: {str(e)}")
