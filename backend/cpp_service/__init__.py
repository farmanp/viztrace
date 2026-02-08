"""
C++ execution service using GDB Machine Interface (GDB/MI) for step-through debugging.

This module provides C++ code execution with detailed tracing capabilities via GDB/MI,
enabling step-by-step debugging visualization similar to the Python tracer.

Components:
- runner.py: GDB/MI process communication and execution coordination
- mi_parser.py: Parse GDB/MI output to TraceEvent format

Usage:
    from cpp_service import run_cpp
    result = await run_cpp(code, timeout=5.0)
"""

from .runner import run_cpp, CppServiceError

__all__ = ['run_cpp', 'CppServiceError']
