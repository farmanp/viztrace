"""
AST Graph Parser Module

Parses Python source code and builds an AST graph for visualization.
Generates nodes with unique IDs and edges representing parent-child relationships.
"""

import ast
from typing import Any


# Node types to include in the visualization
IMPORTANT_NODE_TYPES = frozenset({
    'Module',
    'FunctionDef',
    'AsyncFunctionDef',
    'ClassDef',
    'For',
    'AsyncFor',
    'While',
    'If',
    'With',
    'AsyncWith',
    'Try',
    'TryStar',
    'Return',
    'Yield',
    'YieldFrom',
    'Raise',
    'Call',
    'Assign',
    'AugAssign',
    'AnnAssign',
})


def _get_node_id(node: ast.AST) -> str:
    """Generate a unique ID for an AST node."""
    node_type = node.__class__.__name__
    lineno = getattr(node, 'lineno', 1)
    col_offset = getattr(node, 'col_offset', 0)
    return f"{node_type}_{lineno}_{col_offset}"


def _get_args_string(args: ast.arguments) -> str:
    """Convert function arguments to a readable string."""
    parts = []

    # Positional-only args (before /)
    for arg in args.posonlyargs:
        parts.append(arg.arg)

    # Regular positional args
    num_defaults = len(args.defaults)
    num_args = len(args.args)
    for i, arg in enumerate(args.args):
        if i >= num_args - num_defaults:
            parts.append(f"{arg.arg}=...")
        else:
            parts.append(arg.arg)

    # *args
    if args.vararg:
        parts.append(f"*{args.vararg.arg}")
    elif args.kwonlyargs:
        parts.append("*")

    # Keyword-only args
    num_kw_defaults = len(args.kw_defaults)
    for i, arg in enumerate(args.kwonlyargs):
        if args.kw_defaults[i] is not None:
            parts.append(f"{arg.arg}=...")
        else:
            parts.append(arg.arg)

    # **kwargs
    if args.kwarg:
        parts.append(f"**{args.kwarg.arg}")

    return ", ".join(parts)


def _unparse_expr(node: ast.AST, max_length: int = 30) -> str:
    """Convert an AST expression to a readable string, truncating if needed."""
    try:
        result = ast.unparse(node)
        if len(result) > max_length:
            return result[:max_length - 3] + "..."
        return result
    except Exception:
        return "..."


def _get_func_name(node: ast.expr) -> str:
    """Extract function name from a Call node's func attribute."""
    if isinstance(node, ast.Name):
        return node.id
    elif isinstance(node, ast.Attribute):
        # For method calls like obj.method()
        value_str = _unparse_expr(node.value, max_length=15)
        return f"{value_str}.{node.attr}"
    else:
        return _unparse_expr(node, max_length=20)


def _get_node_label(node: ast.AST) -> str:
    """Generate a human-readable label for an AST node."""
    node_type = node.__class__.__name__

    if node_type == 'Module':
        return "Module"

    elif node_type in ('FunctionDef', 'AsyncFunctionDef'):
        prefix = "async def" if node_type == 'AsyncFunctionDef' else "def"
        args_str = _get_args_string(node.args)
        return f"{prefix} {node.name}({args_str})"

    elif node_type == 'ClassDef':
        return f"class {node.name}"

    elif node_type in ('For', 'AsyncFor'):
        prefix = "async for" if node_type == 'AsyncFor' else "for"
        target = _unparse_expr(node.target)
        return f"{prefix} {target} in ..."

    elif node_type == 'While':
        test = _unparse_expr(node.test)
        return f"while {test}"

    elif node_type == 'If':
        test = _unparse_expr(node.test)
        return f"if {test}"

    elif node_type in ('With', 'AsyncWith'):
        prefix = "async with" if node_type == 'AsyncWith' else "with"
        if node.items:
            item = node.items[0]
            context = _unparse_expr(item.context_expr)
            if item.optional_vars:
                var = _unparse_expr(item.optional_vars)
                return f"{prefix} {context} as {var}"
            return f"{prefix} {context}"
        return prefix

    elif node_type in ('Try', 'TryStar'):
        return "try" if node_type == 'Try' else "try*"

    elif node_type == 'Return':
        if node.value:
            value = _unparse_expr(node.value)
            return f"return {value}"
        return "return"

    elif node_type == 'Yield':
        if node.value:
            value = _unparse_expr(node.value)
            return f"yield {value}"
        return "yield"

    elif node_type == 'YieldFrom':
        value = _unparse_expr(node.value)
        return f"yield from {value}"

    elif node_type == 'Raise':
        if node.exc:
            exc = _unparse_expr(node.exc)
            return f"raise {exc}"
        return "raise"

    elif node_type == 'Call':
        func_name = _get_func_name(node.func)
        return f"call {func_name}()"

    elif node_type == 'Assign':
        targets = ", ".join(_unparse_expr(t) for t in node.targets)
        return f"{targets} = ..."

    elif node_type == 'AugAssign':
        target = _unparse_expr(node.target)
        op = node.op.__class__.__name__.replace('Add', '+=').replace('Sub', '-=') \
            .replace('Mult', '*=').replace('Div', '/=').replace('Mod', '%=') \
            .replace('Pow', '**=').replace('LShift', '<<=').replace('RShift', '>>=') \
            .replace('BitOr', '|=').replace('BitXor', '^=').replace('BitAnd', '&=') \
            .replace('FloorDiv', '//=').replace('MatMult', '@=')
        return f"{target} {op} ..."

    elif node_type == 'AnnAssign':
        target = _unparse_expr(node.target)
        if node.value:
            return f"{target}: ... = ..."
        return f"{target}: ..."

    return node_type


def _calculate_byte_offset(source: str, lineno: int, col_offset: int) -> int:
    """Calculate byte offset from line number and column offset."""
    lines = source.split('\n')
    offset = 0
    for i in range(lineno - 1):
        if i < len(lines):
            offset += len(lines[i].encode('utf-8')) + 1  # +1 for newline
    offset += col_offset
    return offset


def _calculate_end_byte_offset(source: str, end_lineno: int, end_col_offset: int) -> int:
    """Calculate end byte offset from end line number and end column offset."""
    return _calculate_byte_offset(source, end_lineno, end_col_offset)


class ASTGraphBuilder(ast.NodeVisitor):
    """Visitor that builds a graph representation of an AST."""

    def __init__(self, source: str):
        self.source = source
        self.nodes: list[dict[str, Any]] = []
        self.edges: list[dict[str, str]] = []
        self._parent_stack: list[str] = []
        self._node_ids: set[str] = set()

    def _make_unique_id(self, base_id: str) -> str:
        """Ensure node ID is unique by appending a counter if needed."""
        if base_id not in self._node_ids:
            self._node_ids.add(base_id)
            return base_id

        counter = 1
        while f"{base_id}_{counter}" in self._node_ids:
            counter += 1
        unique_id = f"{base_id}_{counter}"
        self._node_ids.add(unique_id)
        return unique_id

    def _add_node(self, node: ast.AST) -> str | None:
        """Add a node to the graph if it's an important type."""
        node_type = node.__class__.__name__

        if node_type not in IMPORTANT_NODE_TYPES:
            return None

        base_id = _get_node_id(node)
        node_id = self._make_unique_id(base_id)

        lineno = getattr(node, 'lineno', 1)
        col_offset = getattr(node, 'col_offset', 0)
        end_lineno = getattr(node, 'end_lineno', lineno)
        end_col_offset = getattr(node, 'end_col_offset', col_offset)

        start_offset = _calculate_byte_offset(self.source, lineno, col_offset)
        end_offset = _calculate_end_byte_offset(self.source, end_lineno, end_col_offset)

        node_data = {
            "id": node_id,
            "type": node_type,
            "label": _get_node_label(node),
            "line": lineno,
            "column": col_offset,
            "start_offset": start_offset,
            "end_offset": end_offset,
        }

        self.nodes.append(node_data)

        # Add edge from parent if there is one
        if self._parent_stack:
            edge = {
                "source": self._parent_stack[-1],
                "target": node_id,
                "type": "contains",
            }
            self.edges.append(edge)

        return node_id

    def generic_visit(self, node: ast.AST) -> None:
        """Visit a node and all its children."""
        node_id = self._add_node(node)

        if node_id:
            self._parent_stack.append(node_id)

        # Visit children
        for child in ast.iter_child_nodes(node):
            self.visit(child)

        if node_id:
            self._parent_stack.pop()


def parse_to_graph(source: str) -> dict[str, list]:
    """
    Parse Python source and return AST graph.

    Args:
        source: Python source code string to parse.

    Returns:
        {
            "nodes": [
                {
                    "id": "FunctionDef_10_0",
                    "type": "FunctionDef",
                    "label": "def fibonacci(n)",
                    "line": 10,
                    "column": 0,
                    "start_offset": 150,
                    "end_offset": 320
                },
                ...
            ],
            "edges": [
                {
                    "source": "Module_1_0",
                    "target": "FunctionDef_10_0",
                    "type": "contains"
                },
                ...
            ]
        }

    Raises:
        SyntaxError: If the source code cannot be parsed.
    """
    tree = ast.parse(source)

    builder = ASTGraphBuilder(source)
    builder.visit(tree)

    return {
        "nodes": builder.nodes,
        "edges": builder.edges,
    }
