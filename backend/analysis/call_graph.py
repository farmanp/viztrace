"""
Call graph builder for Python source code.

This module analyzes Python source code and builds a call graph
showing which functions call which other functions.
"""

import ast
from typing import TypedDict


class Node(TypedDict):
    """Represents a function or module node in the call graph."""
    id: str
    type: str
    line: int


class Edge(TypedDict):
    """Represents a call edge between two nodes."""
    source: str
    target: str
    line: int
    isRecursive: bool


class CallGraph(TypedDict):
    """The complete call graph structure."""
    nodes: list[Node]
    edges: list[Edge]


class FunctionCollector(ast.NodeVisitor):
    """First pass: collect all function definitions."""

    def __init__(self):
        self.functions: dict[str, int] = {}  # name -> line number
        self._scope_stack: list[str] = []

    def _get_qualified_name(self, name: str) -> str:
        """Get the fully qualified name including parent scopes."""
        if self._scope_stack:
            return ".".join(self._scope_stack + [name])
        return name

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """Record function definition."""
        qualified_name = self._get_qualified_name(node.name)
        self.functions[qualified_name] = node.lineno

        # Also register just the simple name for matching calls
        if node.name not in self.functions:
            self.functions[node.name] = node.lineno

        # Visit nested functions
        self._scope_stack.append(node.name)
        self.generic_visit(node)
        self._scope_stack.pop()

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """Record async function definition."""
        qualified_name = self._get_qualified_name(node.name)
        self.functions[qualified_name] = node.lineno

        # Also register just the simple name for matching calls
        if node.name not in self.functions:
            self.functions[node.name] = node.lineno

        # Visit nested functions
        self._scope_stack.append(node.name)
        self.generic_visit(node)
        self._scope_stack.pop()


class CallCollector(ast.NodeVisitor):
    """Second pass: collect all calls within a function."""

    def __init__(self, known_functions: set[str]):
        self.known_functions = known_functions
        self.calls: list[tuple[str, int]] = []  # (function_name, line)

    def visit_Call(self, node: ast.Call) -> None:
        """Record function call if it matches a known function."""
        called_name = self._get_called_name(node.func)

        if called_name and called_name in self.known_functions:
            self.calls.append((called_name, node.lineno))

        # Continue visiting nested calls
        self.generic_visit(node)

    def _get_called_name(self, func_node: ast.expr) -> str | None:
        """Extract the function name from a call expression."""
        if isinstance(func_node, ast.Name):
            # Direct call: foo()
            return func_node.id
        elif isinstance(func_node, ast.Attribute):
            # Method call: obj.method() - only match if method is known
            # This handles cases like self.helper() within a class
            return func_node.attr
        return None


class CallGraphBuilder(ast.NodeVisitor):
    """Build the complete call graph."""

    def __init__(self, known_functions: dict[str, int]):
        self.known_functions = known_functions
        self.known_function_names = set(known_functions.keys())
        self.edges: list[Edge] = []
        self._current_function: str | None = None

    def visit_Module(self, node: ast.Module) -> None:
        """Handle module-level code."""
        # Process module-level calls (calls not inside any function)
        for child in node.body:
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                # Visit function definitions
                self.visit(child)
            else:
                # Collect calls in module-level code
                self._current_function = "<module>"
                call_collector = CallCollector(self.known_function_names)
                call_collector.visit(child)

                for called_name, line in call_collector.calls:
                    self.edges.append({
                        "source": "<module>",
                        "target": called_name,
                        "line": line,
                        "isRecursive": False  # Module can't be recursive
                    })

        self._current_function = None

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """Process function and find its calls."""
        self._process_function(node)

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """Process async function and find its calls."""
        self._process_function(node)

    def _process_function(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        """Process a function definition and collect its calls."""
        previous_function = self._current_function
        self._current_function = node.name

        # Collect all calls within this function
        call_collector = CallCollector(self.known_function_names)
        for child in node.body:
            call_collector.visit(child)

        # Create edges for each call
        for called_name, line in call_collector.calls:
            is_recursive = (node.name == called_name)
            self.edges.append({
                "source": node.name,
                "target": called_name,
                "line": line,
                "isRecursive": is_recursive
            })

        # Visit nested functions
        for child in node.body:
            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef)):
                self.visit(child)

        self._current_function = previous_function


def build_call_graph(source: str) -> CallGraph:
    """
    Build a call graph from Python source.

    Args:
        source: Python source code as a string.

    Returns:
        A dictionary containing:
        - "nodes": List of function nodes with id, type, and line number
        - "edges": List of call edges with source, target, line, and isRecursive flag

    Example:
        >>> code = '''
        ... def fibonacci(n):
        ...     if n <= 1:
        ...         return n
        ...     return fibonacci(n-1) + fibonacci(n-2)
        ...
        ... def main():
        ...     result = fibonacci(10)
        ...     print(result)
        ... '''
        >>> graph = build_call_graph(code)
        >>> graph
        {
            "nodes": [
                {"id": "fibonacci", "type": "function", "line": 2},
                {"id": "main", "type": "function", "line": 7}
            ],
            "edges": [
                {"source": "fibonacci", "target": "fibonacci", "line": 5, "isRecursive": true},
                {"source": "main", "target": "fibonacci", "line": 8, "isRecursive": false}
            ]
        }
    """
    # Parse the source code
    tree = ast.parse(source)

    # First pass: collect all function definitions
    collector = FunctionCollector()
    collector.visit(tree)

    # Build nodes list
    nodes: list[Node] = []
    seen_names: set[str] = set()

    for name, line in collector.functions.items():
        # Avoid duplicates from qualified names
        if name not in seen_names and "." not in name:
            nodes.append({
                "id": name,
                "type": "function",
                "line": line
            })
            seen_names.add(name)

    # Check if there are module-level calls
    has_module_calls = False
    for child in tree.body:
        if not isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef,
                                   ast.ClassDef, ast.Import, ast.ImportFrom)):
            # Check for calls in this statement
            call_collector = CallCollector(set(collector.functions.keys()))
            call_collector.visit(child)
            if call_collector.calls:
                has_module_calls = True
                break

    # Add module node if there are module-level calls
    if has_module_calls:
        nodes.insert(0, {
            "id": "<module>",
            "type": "module",
            "line": 0
        })

    # Second pass: build edges
    builder = CallGraphBuilder(collector.functions)
    builder.visit(tree)

    return {
        "nodes": nodes,
        "edges": builder.edges
    }
