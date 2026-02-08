"""
C++ code execution with GDB Machine Interface (MI) for step-through debugging.

This module provides safe execution of C++ code with detailed tracing via GDB/MI,
enabling step-by-step debugging visualization.

Process flow:
1. Write C++ code to temporary file
2. Compile with debug symbols: g++ -g -o prog temp.cpp
3. Start GDB in MI mode: gdb --interpreter=mi prog
4. Step through execution, capturing frame and variable state
5. Parse *stopped events and -stack-list-locals responses
6. Return trace events compatible with frontend visualization

Security considerations:
- Execution in isolated temp directory
- Configurable timeout (default 5 seconds)
- GDB process killed on timeout
- No network access from executed code
"""

import asyncio
import os
import re
import shutil
import subprocess
import tempfile
from typing import Optional
from dataclasses import dataclass

from .mi_parser import MIParser, MIResult, MIAsyncRecord, MIStreamRecord, TraceEvent


class CppServiceError(Exception):
    """Exception raised for C++ service errors."""
    pass


@dataclass
class CompileResult:
    """Result of C++ compilation."""
    success: bool
    executable_path: str = ""
    error_message: str = ""
    warnings: list = None

    def __post_init__(self):
        if self.warnings is None:
            self.warnings = []


@dataclass
class ExecutionResult:
    """Result of C++ program execution with tracing."""
    stdout: str = ""
    stderr: str = ""
    events: list = None
    terminated: bool = False
    reason: Optional[str] = None

    def __post_init__(self):
        if self.events is None:
            self.events = []

    def to_dict(self) -> dict:
        """Convert to dictionary for JSON serialization."""
        return {
            "stdout": self.stdout,
            "stderr": self.stderr,
            "events": [e.to_dict() if hasattr(e, 'to_dict') else e for e in self.events],
            "terminated": self.terminated,
            "reason": self.reason
        }


class GDBController:
    """
    Controls a GDB process using the Machine Interface (MI) protocol.

    Provides async methods for common debugging operations like stepping,
    getting variables, and managing breakpoints.
    """

    MAX_EVENTS = 10000  # Maximum trace events to prevent infinite loops

    def __init__(self, executable_path: str, source_file: str):
        """
        Initialize the GDB controller.

        Args:
            executable_path: Path to the compiled executable
            source_file: Path to the source file for line mapping
        """
        self.executable_path = executable_path
        self.source_file = source_file
        self.process: Optional[asyncio.subprocess.Process] = None
        self.parser = MIParser()
        self.stdout_buffer: list = []
        self.program_output: list = []
        self.events: list = []
        self.last_function: str = ""
        self.call_stack: list = []  # Track function call/return

    async def start(self) -> bool:
        """
        Start the GDB process in MI mode.

        Returns:
            True if GDB started successfully
        """
        try:
            self.process = await asyncio.create_subprocess_exec(
                'gdb',
                '--interpreter=mi',
                '--quiet',
                self.executable_path,
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=os.path.dirname(self.executable_path)
            )

            # Wait for GDB prompt
            await self._read_until_prompt()
            return True

        except FileNotFoundError:
            raise CppServiceError("GDB not found. Please install GDB to enable C++ debugging.")
        except Exception as e:
            raise CppServiceError(f"Failed to start GDB: {str(e)}")

    async def stop(self):
        """Stop the GDB process."""
        if self.process:
            try:
                # Send quit command
                await self._send_command("-gdb-exit")
                # Wait briefly for clean exit
                try:
                    await asyncio.wait_for(self.process.wait(), timeout=1.0)
                except asyncio.TimeoutError:
                    self.process.terminate()
                    try:
                        await asyncio.wait_for(self.process.wait(), timeout=1.0)
                    except asyncio.TimeoutError:
                        self.process.kill()
            except Exception:
                if self.process:
                    self.process.kill()
            finally:
                self.process = None

    async def _send_command(self, command: str) -> list:
        """
        Send a command to GDB and read the response.

        Args:
            command: GDB/MI command to send

        Returns:
            List of parsed response records
        """
        if not self.process or not self.process.stdin:
            raise CppServiceError("GDB process not running")

        # Send command
        self.process.stdin.write((command + '\n').encode())
        await self.process.stdin.drain()

        # Read response until we get the result
        return await self._read_until_prompt()

    async def _read_until_prompt(self) -> list:
        """
        Read GDB output until we get (gdb) prompt or result record.

        Returns:
            List of parsed records
        """
        if not self.process or not self.process.stdout:
            return []

        records = []
        result_received = False

        while not result_received:
            try:
                line = await asyncio.wait_for(
                    self.process.stdout.readline(),
                    timeout=5.0
                )
            except asyncio.TimeoutError:
                break

            if not line:
                break

            line_str = line.decode('utf-8', errors='replace').strip()

            if not line_str:
                continue

            # Check for GDB prompt
            if line_str == '(gdb)':
                if records:
                    break
                continue

            # Parse the line
            parsed = self.parser.parse_line(line_str)
            if parsed:
                records.append(parsed)

                # Check if we got a result record (command completed)
                if isinstance(parsed, MIResult):
                    result_received = True

                # Capture program output from stream records
                if isinstance(parsed, MIStreamRecord):
                    if parsed.stream_type == 'target':
                        self.program_output.append(parsed.content)

        return records

    async def set_breakpoint_main(self) -> bool:
        """
        Set a breakpoint at main function.

        Returns:
            True if breakpoint was set successfully
        """
        records = await self._send_command("-break-insert main")
        for record in records:
            if isinstance(record, MIResult) and record.record_type == 'done':
                return True
        return False

    async def run_program(self) -> Optional[TraceEvent]:
        """
        Start program execution.

        Returns:
            TraceEvent for the initial stop, or None
        """
        records = await self._send_command("-exec-run")

        for record in records:
            if isinstance(record, MIAsyncRecord) and record.async_class == 'stopped':
                frame = self.parser.extract_frame_info(record.results)
                if frame:
                    self.last_function = frame.func
                    return TraceEvent(
                        type='call',
                        line=frame.line,
                        function=frame.func,
                        locals={}
                    )
        return None

    async def step_line(self) -> Optional[TraceEvent]:
        """
        Execute one source line (step over function calls).

        Returns:
            TraceEvent for the step result, or None
        """
        records = await self._send_command("-exec-next")
        return await self._process_stopped_records(records)

    async def step_into(self) -> Optional[TraceEvent]:
        """
        Step into function calls.

        Returns:
            TraceEvent for the step result, or None
        """
        records = await self._send_command("-exec-step")
        return await self._process_stopped_records(records)

    async def step_out(self) -> Optional[TraceEvent]:
        """
        Step out of current function.

        Returns:
            TraceEvent for the step result, or None
        """
        records = await self._send_command("-exec-finish")
        return await self._process_stopped_records(records)

    async def continue_execution(self) -> Optional[TraceEvent]:
        """
        Continue execution until next breakpoint or end.

        Returns:
            TraceEvent for the stop, or None
        """
        records = await self._send_command("-exec-continue")
        return await self._process_stopped_records(records)

    async def _process_stopped_records(self, records: list) -> Optional[TraceEvent]:
        """
        Process records to find *stopped event and create TraceEvent.

        Args:
            records: List of parsed MI records

        Returns:
            TraceEvent or None
        """
        for record in records:
            if isinstance(record, MIAsyncRecord) and record.async_class == 'stopped':
                reason = record.results.get('reason', '')
                frame = self.parser.extract_frame_info(record.results)

                if not frame:
                    return None

                # Determine event type
                event_type = 'line'
                return_value = None

                if reason == 'function-finished':
                    event_type = 'return'
                    return_value = record.results.get('return-value', '')
                elif reason == 'exited-normally' or reason == 'exited':
                    return None
                elif frame.func != self.last_function:
                    # Function changed - this is a call
                    if len(self.call_stack) == 0 or self.call_stack[-1] != frame.func:
                        event_type = 'call'
                        self.call_stack.append(frame.func)
                    else:
                        # Returning to previous function
                        event_type = 'return'
                        if self.call_stack:
                            self.call_stack.pop()

                self.last_function = frame.func

                return TraceEvent(
                    type=event_type,
                    line=frame.line,
                    function=frame.func,
                    locals={},
                    return_value=return_value
                )

            # Check for program exit
            if isinstance(record, MIAsyncRecord) and record.async_class in ('stopped', 'thread-exited'):
                reason = record.results.get('reason', '')
                if reason in ('exited-normally', 'exited', 'signal-received'):
                    return None

        return None

    async def get_locals(self) -> dict:
        """
        Get local variables in current frame.

        Returns:
            Dictionary of variable names to values
        """
        records = await self._send_command("-stack-list-locals 1")

        for record in records:
            if isinstance(record, MIResult) and record.record_type == 'done':
                return self.parser.extract_locals(record.results)

        return {}

    async def get_all_variables(self) -> dict:
        """
        Get all variables (locals + arguments) in current frame.

        Returns:
            Dictionary of variable names to values
        """
        records = await self._send_command("-stack-list-variables 1")

        for record in records:
            if isinstance(record, MIResult) and record.record_type == 'done':
                return self.parser.extract_variables(record.results)

        return {}

    async def evaluate_expression(self, expr: str) -> Optional[str]:
        """
        Evaluate an expression in the current context.

        Args:
            expr: Expression to evaluate

        Returns:
            Value as string, or None if evaluation failed
        """
        records = await self._send_command(f'-data-evaluate-expression "{expr}"')

        for record in records:
            if isinstance(record, MIResult) and record.record_type == 'done':
                return record.results.get('value', '')

        return None

    async def get_stack_depth(self) -> int:
        """
        Get the current stack depth.

        Returns:
            Number of frames on the stack
        """
        records = await self._send_command("-stack-info-depth")

        for record in records:
            if isinstance(record, MIResult) and record.record_type == 'done':
                depth = record.results.get('depth', '0')
                try:
                    return int(depth)
                except ValueError:
                    return 0

        return 0

    async def trace_execution(self) -> list:
        """
        Trace program execution step by step.

        Runs the program and steps through each line, capturing
        frame and variable state at each step.

        Returns:
            List of TraceEvent objects
        """
        events = []

        # Set breakpoint at main
        if not await self.set_breakpoint_main():
            raise CppServiceError("Failed to set breakpoint at main")

        # Start the program
        initial_event = await self.run_program()
        if initial_event:
            # Get initial locals
            initial_event.locals = await self.get_all_variables()
            events.append(initial_event)

        # Step through the program
        event_count = 0
        while event_count < self.MAX_EVENTS:
            try:
                # Step into to catch function calls
                event = await self.step_into()

                if event is None:
                    # Program exited or error
                    break

                # Get current variables
                event.locals = await self.get_all_variables()
                events.append(event)
                event_count += 1

            except Exception as e:
                # Stop on any error
                break

        return events


def compile_cpp(source: str, work_dir: str) -> CompileResult:
    """
    Compile C++ source code with debug symbols.

    Args:
        source: C++ source code
        work_dir: Working directory for compilation

    Returns:
        CompileResult with compilation status
    """
    source_file = os.path.join(work_dir, 'program.cpp')
    executable = os.path.join(work_dir, 'program')

    # Write source to file
    with open(source_file, 'w') as f:
        f.write(source)

    # Compile with debug symbols
    try:
        result = subprocess.run(
            ['g++', '-g', '-O0', '-std=c++17', '-o', executable, source_file],
            capture_output=True,
            text=True,
            timeout=30,
            cwd=work_dir
        )

        if result.returncode != 0:
            return CompileResult(
                success=False,
                error_message=result.stderr or "Compilation failed"
            )

        # Check for warnings
        warnings = []
        if result.stderr:
            warnings = [line for line in result.stderr.split('\n') if 'warning:' in line.lower()]

        return CompileResult(
            success=True,
            executable_path=executable,
            warnings=warnings
        )

    except subprocess.TimeoutExpired:
        return CompileResult(
            success=False,
            error_message="Compilation timed out"
        )
    except FileNotFoundError:
        return CompileResult(
            success=False,
            error_message="g++ compiler not found. Please install a C++ compiler."
        )
    except Exception as e:
        return CompileResult(
            success=False,
            error_message=f"Compilation error: {str(e)}"
        )


def validate_cpp_code(source: str) -> tuple:
    """
    Basic validation of C++ code for safety.

    Args:
        source: C++ source code

    Returns:
        Tuple of (is_valid, error_message)
    """
    # Check for potentially dangerous includes
    dangerous_patterns = [
        (r'#include\s*<\s*fstream\s*>', "File I/O operations are not allowed"),
        (r'#include\s*<\s*filesystem\s*>', "Filesystem operations are not allowed"),
        (r'#include\s*<\s*sys/', "System headers are not allowed"),
        (r'#include\s*<\s*unistd\.h\s*>', "Unix system calls are not allowed"),
        (r'#include\s*<\s*windows\.h\s*>', "Windows system calls are not allowed"),
        (r'#include\s*<\s*cstdlib\s*>', None),  # Allow but monitor
        (r'\bsystem\s*\(', "system() calls are not allowed"),
        (r'\bexec[vl]?[pe]?\s*\(', "exec() calls are not allowed"),
        (r'\bfork\s*\(', "fork() is not allowed"),
        (r'\bpopen\s*\(', "popen() is not allowed"),
        (r'\bsocket\s*\(', "Network operations are not allowed"),
        (r'\bconnect\s*\(', "Network operations are not allowed"),
        (r'\basm\s*\(', "Inline assembly is not allowed"),
        (r'__asm', "Inline assembly is not allowed"),
    ]

    for pattern, message in dangerous_patterns:
        if message and re.search(pattern, source, re.IGNORECASE):
            return False, message

    # Check for basic structure - should have main function
    if not re.search(r'\bmain\s*\(', source):
        return False, "Code must have a main() function"

    return True, ""


async def run_cpp(code: str, timeout: float = 5.0) -> dict:
    """
    Execute C++ code with GDB tracing.

    Args:
        code: C++ source code
        timeout: Maximum execution time in seconds (default 5.0)

    Returns:
        Dictionary with:
            - stdout: Captured standard output
            - stderr: Captured standard error
            - events: List of trace events (line, call, return)
            - terminated: Whether execution was terminated early
            - reason: Reason for termination if terminated
    """
    result = ExecutionResult()

    # Validate code
    is_valid, error_msg = validate_cpp_code(code)
    if not is_valid:
        result.terminated = True
        result.reason = error_msg
        return result.to_dict()

    # Create temporary directory
    work_dir = tempfile.mkdtemp(prefix='cpp_visualizer_')

    try:
        # Compile the code
        compile_result = compile_cpp(code, work_dir)

        if not compile_result.success:
            result.terminated = True
            result.reason = compile_result.error_message
            result.stderr = compile_result.error_message
            return result.to_dict()

        # Add any compilation warnings
        if compile_result.warnings:
            result.stderr = '\n'.join(compile_result.warnings)

        # Create GDB controller
        source_file = os.path.join(work_dir, 'program.cpp')
        gdb = GDBController(compile_result.executable_path, source_file)

        try:
            # Start GDB with timeout
            await asyncio.wait_for(gdb.start(), timeout=5.0)

            # Trace execution with timeout
            try:
                events = await asyncio.wait_for(
                    gdb.trace_execution(),
                    timeout=timeout
                )
                result.events = events

                # Collect program output
                if gdb.program_output:
                    result.stdout = ''.join(gdb.program_output)

            except asyncio.TimeoutError:
                result.terminated = True
                result.reason = f"Execution timed out after {timeout} seconds"

        except CppServiceError as e:
            result.terminated = True
            result.reason = str(e)

        except asyncio.TimeoutError:
            result.terminated = True
            result.reason = "GDB startup timed out"

        finally:
            await gdb.stop()

    except Exception as e:
        result.terminated = True
        result.reason = f"Execution failed: {str(e)}"

    finally:
        # Clean up temporary directory
        try:
            shutil.rmtree(work_dir)
        except Exception:
            pass

    return result.to_dict()


# Synchronous wrapper for testing
def run_cpp_sync(code: str, timeout: float = 5.0) -> dict:
    """
    Synchronous wrapper for run_cpp.

    Args:
        code: C++ source code
        timeout: Maximum execution time in seconds

    Returns:
        Execution result dictionary
    """
    return asyncio.run(run_cpp(code, timeout))


if __name__ == "__main__":
    # Test code
    test_code = '''
#include <iostream>
using namespace std;

int fibonacci(int n) {
    if (n <= 1) {
        return n;
    }
    return fibonacci(n - 1) + fibonacci(n - 2);
}

int main() {
    for (int i = 0; i < 5; i++) {
        int result = fibonacci(i);
        cout << "fib(" << i << ") = " << result << endl;
    }
    return 0;
}
'''

    print("Testing C++ execution with GDB tracing...")
    result = run_cpp_sync(test_code)
    print(f"stdout: {result['stdout']}")
    print(f"stderr: {result['stderr']}")
    print(f"terminated: {result['terminated']}")
    print(f"reason: {result['reason']}")
    print(f"events count: {len(result['events'])}")
    print("\nFirst 10 events:")
    for event in result['events'][:10]:
        print(f"  {event}")
