"""
Rust Service - Python wrapper for the Rust tracer binary.

This module provides a Python interface to the Rust code execution service.
It invokes the compiled rust_tracer binary to instrument and execute Rust code
with step-through tracing.
"""

import asyncio
import json
import os
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional


class RustServiceError(Exception):
    """Exception raised when the Rust service encounters an error."""
    pass


# Path to the Rust tracer binary
RUST_SERVICE_DIR = Path(__file__).parent
RUST_TRACER_BINARY = RUST_SERVICE_DIR / "target" / "release" / "rust_tracer"
RUST_TRACER_DEBUG = RUST_SERVICE_DIR / "target" / "debug" / "rust_tracer"


def get_tracer_binary() -> Optional[Path]:
    """Get the path to the rust_tracer binary, if available."""
    if RUST_TRACER_BINARY.exists():
        return RUST_TRACER_BINARY
    if RUST_TRACER_DEBUG.exists():
        return RUST_TRACER_DEBUG
    return None


def is_available() -> bool:
    """Check if the Rust service is available."""
    # Check if the binary exists
    binary = get_tracer_binary()
    if binary:
        return True

    # Check if cargo is available for building
    try:
        result = subprocess.run(
            ["cargo", "--version"],
            capture_output=True,
            timeout=5
        )
        return result.returncode == 0
    except (subprocess.TimeoutExpired, FileNotFoundError):
        return False


async def run_rust(code: str, timeout: int = 30000) -> Dict[str, Any]:
    """
    Execute Rust code with tracing.

    Args:
        code: The Rust source code to execute
        timeout: Timeout in milliseconds (default 30000ms = 30s for Rust compile)

    Returns:
        Dict containing:
        - stdout: Standard output from the program
        - stderr: Standard error from the program
        - events: List of trace events
        - terminated: Whether execution was terminated early
        - reason: Reason for termination (if any)
    """
    timeout_secs = timeout / 1000

    # Get the tracer binary
    binary = get_tracer_binary()

    if binary:
        # Use the compiled binary
        return await _run_with_binary(binary, code, timeout_secs)
    else:
        # Try to build and run using cargo
        return await _run_with_cargo(code, timeout_secs)


async def _run_with_binary(binary: Path, code: str, timeout_secs: float) -> Dict[str, Any]:
    """Run using the pre-compiled binary."""
    try:
        # Create a temporary file for the source code
        with tempfile.NamedTemporaryFile(mode='w', suffix='.rs', delete=False) as f:
            f.write(code)
            temp_file = f.name

        try:
            # Run the tracer
            process = await asyncio.create_subprocess_exec(
                str(binary),
                "--file", temp_file,
                "--timeout", str(int(timeout_secs)),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )

            try:
                stdout, stderr = await asyncio.wait_for(
                    process.communicate(),
                    timeout=timeout_secs + 5  # Extra buffer for process overhead
                )
            except asyncio.TimeoutError:
                process.kill()
                return {
                    "stdout": "",
                    "stderr": "Execution timed out",
                    "events": [],
                    "terminated": True,
                    "reason": "timeout"
                }

            # Parse the JSON output
            stdout_str = stdout.decode('utf-8')
            stderr_str = stderr.decode('utf-8')

            try:
                result = json.loads(stdout_str)
                return result
            except json.JSONDecodeError:
                return {
                    "stdout": stdout_str,
                    "stderr": stderr_str,
                    "events": [],
                    "terminated": True,
                    "reason": "invalid_output"
                }

        finally:
            # Clean up temp file
            try:
                os.unlink(temp_file)
            except OSError:
                pass

    except Exception as e:
        raise RustServiceError(f"Failed to run Rust code: {str(e)}")


async def _run_with_cargo(code: str, timeout_secs: float) -> Dict[str, Any]:
    """
    Run using cargo run (for when binary is not pre-compiled).
    This is slower but works without pre-building.
    """
    try:
        # Create a temporary file for the source code
        with tempfile.NamedTemporaryFile(mode='w', suffix='.rs', delete=False) as f:
            f.write(code)
            temp_file = f.name

        try:
            # Run cargo run from the rust_service directory
            process = await asyncio.create_subprocess_exec(
                "cargo", "run", "--quiet", "--",
                "--file", temp_file,
                "--timeout", str(int(timeout_secs)),
                cwd=str(RUST_SERVICE_DIR),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )

            try:
                stdout, stderr = await asyncio.wait_for(
                    process.communicate(),
                    timeout=timeout_secs + 60  # Extra time for cargo build
                )
            except asyncio.TimeoutError:
                process.kill()
                return {
                    "stdout": "",
                    "stderr": "Execution timed out (including cargo build time)",
                    "events": [],
                    "terminated": True,
                    "reason": "timeout"
                }

            stdout_str = stdout.decode('utf-8')
            stderr_str = stderr.decode('utf-8')

            # Try to parse JSON output
            try:
                result = json.loads(stdout_str)
                return result
            except json.JSONDecodeError:
                # Check if it's a cargo build error
                if "error" in stderr_str.lower() or "warning" in stderr_str.lower():
                    return {
                        "stdout": stdout_str,
                        "stderr": stderr_str,
                        "events": [],
                        "terminated": True,
                        "reason": "compile_error"
                    }
                return {
                    "stdout": stdout_str,
                    "stderr": stderr_str,
                    "events": [],
                    "terminated": True,
                    "reason": "invalid_output"
                }

        finally:
            try:
                os.unlink(temp_file)
            except OSError:
                pass

    except FileNotFoundError:
        raise RustServiceError("Cargo not found. Please install Rust: https://rustup.rs")
    except Exception as e:
        raise RustServiceError(f"Failed to run Rust code: {str(e)}")


# For synchronous usage
def run_rust_sync(code: str, timeout: int = 30000) -> Dict[str, Any]:
    """Synchronous wrapper for run_rust."""
    return asyncio.run(run_rust(code, timeout))
