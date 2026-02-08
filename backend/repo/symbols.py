"""
Python symbol extraction from AST.

Extracts function and class definitions with their line ranges
for mapping git diffs to changed symbols.
"""

import ast
from typing import List, Dict, Tuple, Optional
from pathlib import Path


class Symbol:
    """Represents a Python symbol (function or class)."""
    
    def __init__(
        self,
        name: str,
        qualified_name: str,
        kind: str,  # 'function', 'class', 'method'
        start_line: int,
        end_line: int,
        parent: Optional[str] = None
    ):
        self.name = name
        self.qualified_name = qualified_name
        self.kind = kind
        self.start_line = start_line
        self.end_line = end_line
        self.parent = parent
    
    def to_dict(self) -> Dict:
        return {
            "name": self.name,
            "qualified_name": self.qualified_name,
            "kind": self.kind,
            "start_line": self.start_line,
            "end_line": self.end_line,
            "parent": self.parent
        }
    
    def contains_line(self, line: int) -> bool:
        """Check if this symbol contains the given line."""
        return self.start_line <= line <= self.end_line


class SymbolExtractor(ast.NodeVisitor):
    """Extracts symbols from Python AST."""
    
    def __init__(self):
        self.symbols: List[Symbol] = []
        self._scope_stack: List[str] = []  # Track nested scopes
    
    def _get_qualified_name(self, name: str) -> str:
        """Get fully qualified name including parent scopes."""
        if self._scope_stack:
            return ".".join(self._scope_stack + [name])
        return name
    
    def _get_end_line(self, node: ast.AST) -> int:
        """Get the last line of a node."""
        # Try to get end_lineno (Python 3.8+)
        if hasattr(node, 'end_lineno') and node.end_lineno:
            return node.end_lineno
        
        # Fallback: walk the tree to find the maximum line number
        max_line = node.lineno if hasattr(node, 'lineno') else 0
        for child in ast.walk(node):
            if hasattr(child, 'lineno') and child.lineno:
                max_line = max(max_line, child.lineno)
            if hasattr(child, 'end_lineno') and child.end_lineno:
                max_line = max(max_line, child.end_lineno)
        return max_line
    
    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        """Visit function definition."""
        qualified_name = self._get_qualified_name(node.name)
        parent = self._scope_stack[-1] if self._scope_stack else None
        kind = "method" if parent else "function"
        
        symbol = Symbol(
            name=node.name,
            qualified_name=qualified_name,
            kind=kind,
            start_line=node.lineno,
            end_line=self._get_end_line(node),
            parent=parent
        )
        self.symbols.append(symbol)
        
        # Visit nested definitions
        self._scope_stack.append(node.name)
        self.generic_visit(node)
        self._scope_stack.pop()
    
    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        """Visit async function definition."""
        # Treat async functions the same as regular functions
        qualified_name = self._get_qualified_name(node.name)
        parent = self._scope_stack[-1] if self._scope_stack else None
        kind = "method" if parent else "function"
        
        symbol = Symbol(
            name=node.name,
            qualified_name=qualified_name,
            kind=kind,
            start_line=node.lineno,
            end_line=self._get_end_line(node),
            parent=parent
        )
        self.symbols.append(symbol)
        
        # Visit nested definitions
        self._scope_stack.append(node.name)
        self.generic_visit(node)
        self._scope_stack.pop()
    
    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        """Visit class definition."""
        qualified_name = self._get_qualified_name(node.name)
        parent = self._scope_stack[-1] if self._scope_stack else None
        
        symbol = Symbol(
            name=node.name,
            qualified_name=qualified_name,
            kind="class",
            start_line=node.lineno,
            end_line=self._get_end_line(node),
            parent=parent
        )
        self.symbols.append(symbol)
        
        # Visit methods and nested classes
        self._scope_stack.append(node.name)
        self.generic_visit(node)
        self._scope_stack.pop()


def extract_symbols(source_code: str) -> List[Symbol]:
    """
    Extract all symbols (functions, classes) from Python source code.
    
    Args:
        source_code: Python source code string
        
    Returns:
        List of Symbol objects
    """
    try:
        tree = ast.parse(source_code)
        extractor = SymbolExtractor()
        extractor.visit(tree)
        return extractor.symbols
    except SyntaxError:
        # Return empty list if code has syntax errors
        return []


def map_lines_to_symbols(symbols: List[Symbol], changed_lines: List[int]) -> List[Symbol]:
    """
    Map changed line numbers to symbols that contain those lines.
    
    Args:
        symbols: List of symbols in the file
        changed_lines: List of line numbers that changed
        
    Returns:
        List of symbols that contain any of the changed lines
    """
    changed_symbols = []
    seen_qualified_names = set()
    
    for line in changed_lines:
        for symbol in symbols:
            if symbol.contains_line(line) and symbol.qualified_name not in seen_qualified_names:
                changed_symbols.append(symbol)
                seen_qualified_names.add(symbol.qualified_name)
    
    return changed_symbols


def classify_symbol_change(
    base_symbols: List[Symbol],
    head_symbols: List[Symbol],
    qualified_name: str
) -> str:
    """
    Classify how a symbol changed between base and head.
    
    Args:
        base_symbols: Symbols from base version
        head_symbols: Symbols from head version
        qualified_name: Qualified name of the symbol
        
    Returns:
        'added', 'deleted', or 'modified'
    """
    in_base = any(s.qualified_name == qualified_name for s in base_symbols)
    in_head = any(s.qualified_name == qualified_name for s in head_symbols)
    
    if in_head and not in_base:
        return 'added'
    elif in_base and not in_head:
        return 'deleted'
    else:
        return 'modified'
