"""
Heuristic time complexity analysis for Python functions.

This module provides pattern-based analysis with confidence scoring
to estimate the time complexity of Python code.
"""

import ast
from typing import Optional


class ComplexityAnalyzer(ast.NodeVisitor):
    """AST visitor that analyzes code patterns to estimate time complexity."""

    def __init__(self):
        self.max_loop_depth = 0
        self.current_loop_depth = 0
        self.recursive_functions: dict[str, int] = {}  # function_name -> recursive_call_count
        self.current_function: Optional[str] = None
        self.has_halving_pattern = False
        self.loop_variables: set[str] = set()
        self.function_definitions: set[str] = set()

    def visit_FunctionDef(self, node: ast.FunctionDef):
        """Track function definitions and analyze for recursion."""
        self.function_definitions.add(node.name)
        previous_function = self.current_function
        self.current_function = node.name

        if node.name not in self.recursive_functions:
            self.recursive_functions[node.name] = 0

        self.generic_visit(node)
        self.current_function = previous_function

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef):
        """Handle async function definitions the same as regular functions."""
        self.function_definitions.add(node.name)
        previous_function = self.current_function
        self.current_function = node.name

        if node.name not in self.recursive_functions:
            self.recursive_functions[node.name] = 0

        self.generic_visit(node)
        self.current_function = previous_function

    def visit_Call(self, node: ast.Call):
        """Detect recursive calls."""
        if self.current_function is not None:
            if isinstance(node.func, ast.Name):
                if node.func.id == self.current_function:
                    self.recursive_functions[self.current_function] += 1
            elif isinstance(node.func, ast.Attribute):
                if node.func.attr == self.current_function:
                    self.recursive_functions[self.current_function] += 1

        self.generic_visit(node)

    def visit_For(self, node: ast.For):
        """Track for loop nesting depth."""
        if isinstance(node.target, ast.Name):
            self.loop_variables.add(node.target.id)

        self.current_loop_depth += 1
        self.max_loop_depth = max(self.max_loop_depth, self.current_loop_depth)
        self.generic_visit(node)
        self.current_loop_depth -= 1

    def visit_While(self, node: ast.While):
        """Track while loop nesting depth and detect halving patterns."""
        self.current_loop_depth += 1
        self.max_loop_depth = max(self.max_loop_depth, self.current_loop_depth)

        # Check for halving patterns in the loop body
        for child in ast.walk(node):
            if self._is_halving_pattern(child):
                self.has_halving_pattern = True
                break

        self.generic_visit(node)
        self.current_loop_depth -= 1

    def visit_AugAssign(self, node: ast.AugAssign):
        """Detect halving patterns like x //= 2 or x >>= 1."""
        if self._is_halving_augassign(node):
            self.has_halving_pattern = True
        self.generic_visit(node)

    def visit_Assign(self, node: ast.Assign):
        """Detect halving patterns like x = x // 2."""
        if self._is_halving_assign(node):
            self.has_halving_pattern = True
        self.generic_visit(node)

    def _is_halving_pattern(self, node: ast.AST) -> bool:
        """Check if a node represents a halving pattern."""
        if isinstance(node, ast.AugAssign):
            return self._is_halving_augassign(node)
        elif isinstance(node, ast.Assign):
            return self._is_halving_assign(node)
        return False

    def _is_halving_augassign(self, node: ast.AugAssign) -> bool:
        """Check for x //= 2 or x >>= 1 patterns."""
        if isinstance(node.target, ast.Name):
            # x //= 2
            if isinstance(node.op, ast.FloorDiv):
                if isinstance(node.value, ast.Constant) and node.value.value == 2:
                    return True
            # x >>= 1
            if isinstance(node.op, ast.RShift):
                if isinstance(node.value, ast.Constant) and node.value.value == 1:
                    return True
        return False

    def _is_halving_assign(self, node: ast.Assign) -> bool:
        """Check for x = x // 2 pattern."""
        if len(node.targets) != 1:
            return False

        target = node.targets[0]
        if not isinstance(target, ast.Name):
            return False

        value = node.value
        if isinstance(value, ast.BinOp):
            # x = x // 2
            if isinstance(value.op, ast.FloorDiv):
                if isinstance(value.left, ast.Name) and value.left.id == target.id:
                    if isinstance(value.right, ast.Constant) and value.right.value == 2:
                        return True
            # x = x >> 1
            if isinstance(value.op, ast.RShift):
                if isinstance(value.left, ast.Name) and value.left.id == target.id:
                    if isinstance(value.right, ast.Constant) and value.right.value == 1:
                        return True
        return False


def _get_confidence_level(score: float) -> str:
    """Convert a numeric confidence score to a level string."""
    if score >= 0.8:
        return "high"
    elif score >= 0.5:
        return "medium"
    else:
        return "low"


def _determine_complexity(analyzer: ComplexityAnalyzer) -> tuple[str, float, list[str], str]:
    """
    Determine complexity based on analyzed patterns.

    Returns:
        Tuple of (complexity, confidence_score, assumptions, reasoning)
    """
    max_recursive_calls = 0
    recursive_function_name = None

    for func_name, call_count in analyzer.recursive_functions.items():
        if call_count > max_recursive_calls:
            max_recursive_calls = call_count
            recursive_function_name = func_name

    # Check for halving patterns with loops (logarithmic)
    if analyzer.has_halving_pattern and analyzer.max_loop_depth >= 1:
        return (
            "O(log n)",
            0.85,
            ["n is the input value being halved"],
            "Loop with halving pattern (x //= 2 or x >>= 1 or x = x // 2)"
        )

    # Check for recursion patterns
    if max_recursive_calls > 0:
        if max_recursive_calls >= 2:
            return (
                "O(2^n)",
                0.65,
                ["n is the recursion depth", "Each call branches into two recursive calls"],
                f"Recursive function '{recursive_function_name}' with {max_recursive_calls} recursive calls"
            )
        else:
            return (
                "O(n)",
                0.65,
                ["n is the recursion depth"],
                f"Recursive function '{recursive_function_name}' with single recursive call"
            )

    # Check for loop nesting
    if analyzer.max_loop_depth == 0:
        return (
            "O(1)",
            0.9,
            ["No loops or recursion detected"],
            "No loops, no recursion - constant time operations only"
        )
    elif analyzer.max_loop_depth == 1:
        return (
            "O(n)",
            0.85,
            ["n is the length of the input being iterated"],
            "Single for-loop iterating over input"
        )
    elif analyzer.max_loop_depth == 2:
        return (
            "O(n^2)",
            0.7,
            ["n is the length of the input", "Both loops iterate over the same or similar-sized input"],
            "Nested loops (depth 2) - quadratic complexity"
        )
    else:
        return (
            f"O(n^{analyzer.max_loop_depth})",
            0.6,
            ["n is the length of the input", f"All {analyzer.max_loop_depth} nested loops iterate over similar-sized input"],
            f"Nested loops (depth {analyzer.max_loop_depth}) - polynomial complexity"
        )


def analyze_complexity(source: str) -> dict:
    """
    Analyze time complexity of Python code.

    This function uses heuristic pattern matching to estimate the time
    complexity of the provided Python source code. It examines:
    - Loop nesting depth
    - Recursive function calls
    - Halving patterns (binary search-like operations)

    Args:
        source: Python source code as a string

    Returns:
        {
            "complexity": "O(n)",
            "confidence": "high",
            "assumptions": ["n is the length of the input array"],
            "reasoning": "Single for-loop iterating over input"
        }

    Raises:
        SyntaxError: If the source code cannot be parsed
    """
    try:
        tree = ast.parse(source)
    except SyntaxError as e:
        return {
            "complexity": "Unknown",
            "confidence": "low",
            "assumptions": [],
            "reasoning": f"Failed to parse source code: {e}"
        }

    analyzer = ComplexityAnalyzer()
    analyzer.visit(tree)

    complexity, confidence_score, assumptions, reasoning = _determine_complexity(analyzer)

    return {
        "complexity": complexity,
        "confidence": _get_confidence_level(confidence_score),
        "assumptions": assumptions,
        "reasoning": reasoning
    }
