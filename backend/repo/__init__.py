"""
Repository analysis and code review module.

Provides git worktree management, symbol indexing, impact analysis,
and filtered trace replay for local repository code review.
"""

from .git_ops import (
    validate_repo,
    get_repo_info,
    list_refs,
    create_session_worktrees,
    get_diff,
    cleanup_session,
)

__all__ = [
    "validate_repo",
    "get_repo_info",
    "list_refs",
    "create_session_worktrees",
    "get_diff",
    "cleanup_session",
]
