"""
Java execution service for the code visualizer.

This module provides a Python interface to the Java execution service,
which runs Java code with AST instrumentation for step-through tracing.
"""

import asyncio
import json
import os
import subprocess
from pathlib import Path
from typing import Dict, Any, List


class JavaServiceError(Exception):
    """Exception raised when the Java service encounters an error."""
    pass


# Path to the Java service directory
SERVICE_DIR = Path(__file__).parent
RUN_SCRIPT = SERVICE_DIR / "run.sh"
BUILD_SCRIPT = SERVICE_DIR / "build.sh"


def is_service_available() -> bool:
    """Check if the Java service is built and available."""
    build_dir = SERVICE_DIR / "build"
    lib_dir = SERVICE_DIR / "lib"

    # Check if build directory exists and has compiled classes
    if not build_dir.exists():
        return False

    runner_class = build_dir / "javaservice" / "Runner.class"
    if not runner_class.exists():
        return False

    # Check if JavaParser library is downloaded
    if not lib_dir.exists():
        return False

    javaparser_jars = list(lib_dir.glob("javaparser-core-*.jar"))
    if not javaparser_jars:
        return False

    return True


async def run_java(code: str, timeout_ms: int = 2000) -> Dict[str, Any]:
    """
    Run Java code with tracing.

    Args:
        code: Java source code to execute
        timeout_ms: Execution timeout in milliseconds

    Returns:
        Dict with stdout, stderr, events, terminated, and reason

    Raises:
        JavaServiceError: If the service is not available or fails
    """
    if not is_service_available():
        raise JavaServiceError(
            "Java service is not built. Run 'backend/java_service/build.sh' to set up."
        )

    # Run the Java service
    try:
        # Use asyncio subprocess for non-blocking execution
        process = await asyncio.create_subprocess_exec(
            str(RUN_SCRIPT),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            cwd=str(SERVICE_DIR)
        )

        # Send code to stdin and wait for result
        timeout_seconds = (timeout_ms + 2000) / 1000.0  # Add buffer for compilation
        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(input=code.encode('utf-8')),
                timeout=timeout_seconds
            )
        except asyncio.TimeoutError:
            process.kill()
            await process.wait()
            return {
                "stdout": "",
                "stderr": "Execution timed out",
                "events": [],
                "terminated": True,
                "reason": "timeout"
            }

        stdout_str = stdout.decode('utf-8', errors='replace')
        stderr_str = stderr.decode('utf-8', errors='replace')

        # Parse JSON result from stdout
        try:
            result = json.loads(stdout_str)
            return result
        except json.JSONDecodeError:
            # If we can't parse JSON, return raw output
            return {
                "stdout": stdout_str,
                "stderr": stderr_str,
                "events": [],
                "terminated": process.returncode != 0,
                "reason": "parse_error" if process.returncode != 0 else None
            }

    except FileNotFoundError:
        raise JavaServiceError(
            "Java service run script not found. Run 'backend/java_service/build.sh' to set up."
        )
    except Exception as e:
        raise JavaServiceError(f"Failed to run Java service: {str(e)}")


def build_service() -> bool:
    """
    Build the Java service.

    Returns:
        True if build was successful, False otherwise
    """
    try:
        result = subprocess.run(
            ["bash", str(BUILD_SCRIPT)],
            cwd=str(SERVICE_DIR),
            capture_output=True,
            text=True,
            timeout=60
        )
        return result.returncode == 0
    except Exception:
        return False


# Export public interface
__all__ = ['run_java', 'JavaServiceError', 'is_service_available', 'build_service']
