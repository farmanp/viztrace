"""
Git operations for repository code review.

Handles worktree creation, diff analysis, and session management
using git commands via subprocess.
"""

import hashlib
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Optional, Dict, List, Tuple


# Base directories for worktrees and cache
WORKTREE_BASE = Path(__file__).parent.parent / ".worktrees"
CACHE_BASE = Path(__file__).parent.parent / ".cache"

# Session storage (in-memory for now, can be persisted later)
_sessions: Dict[str, Dict] = {}


class GitError(Exception):
    """Raised when git operations fail."""
    pass


def _run_git(args: List[str], cwd: str, check: bool = True) -> subprocess.CompletedProcess:
    """Run a git command and return the result."""
    try:
        result = subprocess.run(
            ["git"] + args,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=30,
            check=check
        )
        return result
    except subprocess.TimeoutExpired as e:
        raise GitError(f"Git command timed out: {' '.join(args)}")
    except subprocess.CalledProcessError as e:
        raise GitError(f"Git command failed: {e.stderr}")


def validate_repo(path: str) -> Tuple[bool, str]:
    """
    Validate that the path is a git repository.
    
    Returns:
        Tuple of (is_valid, error_message)
    """
    path_obj = Path(path)
    
    if not path_obj.exists():
        return False, f"Path does not exist: {path}"
    
    if not path_obj.is_dir():
        return False, f"Path is not a directory: {path}"
    
    # Check if it's a git repo
    result = _run_git(["rev-parse", "--git-dir"], cwd=path, check=False)
    if result.returncode != 0:
        return False, f"Not a git repository: {path}"
    
    return True, ""


def get_repo_info(path: str) -> Dict[str, str]:
    """
    Get basic repository information.
    
    Returns:
        {
            "head_sha": "abc123...",
            "default_branch": "main"  # or "master", etc.
        }
    """
    # Get HEAD SHA
    result = _run_git(["rev-parse", "HEAD"], cwd=path)
    head_sha = result.stdout.strip()
    
    # Try to get default branch (origin/HEAD points to it)
    result = _run_git(["symbolic-ref", "refs/remotes/origin/HEAD"], cwd=path, check=False)
    if result.returncode == 0:
        # Output is like "refs/remotes/origin/main"
        default_branch = result.stdout.strip().split('/')[-1]
    else:
        # Fallback: try common names
        for branch in ["main", "master", "develop"]:
            result = _run_git(["rev-parse", "--verify", branch], cwd=path, check=False)
            if result.returncode == 0:
                default_branch = branch
                break
        else:
            # Last resort: use current branch
            result = _run_git(["branch", "--show-current"], cwd=path, check=False)
            default_branch = result.stdout.strip() or "HEAD"
    
    return {
        "head_sha": head_sha,
        "default_branch": default_branch
    }


def list_refs(path: str, limit: int = 50) -> Dict[str, List[Dict]]:
    """
    List branches and recent commits.
    
    Returns:
        {
            "branches": [{"name": "main", "sha": "abc123..."}],
            "commits": [{"sha": "abc123...", "message": "...", "author": "...", "date": "..."}]
        }
    """
    # List local branches
    result = _run_git(["for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads/"], cwd=path)
    branches = []
    for line in result.stdout.strip().split('\n'):
        if line:
            parts = line.split()
            if len(parts) >= 2:
                branches.append({"name": parts[0], "sha": parts[1]})
    
    # List recent commits
    result = _run_git([
        "log",
        f"-{limit}",
        "--format=%H|%s|%an|%ai"
    ], cwd=path)
    
    commits = []
    for line in result.stdout.strip().split('\n'):
        if line:
            parts = line.split('|', 3)
            if len(parts) == 4:
                commits.append({
                    "sha": parts[0],
                    "message": parts[1],
                    "author": parts[2],
                    "date": parts[3]
                })
    
    return {
        "branches": branches,
        "commits": commits
    }


def _resolve_ref_to_sha(path: str, ref: str) -> str:
    """Resolve a ref (branch, tag, SHA) to a full SHA."""
    result = _run_git(["rev-parse", ref], cwd=path)
    return result.stdout.strip()


def _generate_session_id(repo_path: str, base_sha: str, head_sha: str) -> str:
    """Generate a stable session ID from repo path and SHAs."""
    content = f"{repo_path}|{base_sha}|{head_sha}"
    return hashlib.sha256(content.encode()).hexdigest()[:16]


def create_session_worktrees(repo_path: str, base_ref: str, head_ref: str) -> Dict:
    """
    Create worktrees for base and head refs.
    
    Returns:
        {
            "session_id": "...",
            "base_sha": "...",
            "head_sha": "...",
            "base_worktree": "/abs/path/to/worktree",
            "head_worktree": "/abs/path/to/worktree"
        }
    """
    # Resolve refs to SHAs
    base_sha = _resolve_ref_to_sha(repo_path, base_ref)
    head_sha = _resolve_ref_to_sha(repo_path, head_ref)
    
    # Generate session ID
    session_id = _generate_session_id(repo_path, base_sha, head_sha)
    
    # Check if session already exists
    if session_id in _sessions:
        session = _sessions[session_id]
        # Verify worktrees still exist
        if (Path(session["base_worktree"]).exists() and 
            Path(session["head_worktree"]).exists()):
            return session
        else:
            # Worktrees were deleted, clean up and recreate
            del _sessions[session_id]
    
    # Create session directory
    session_dir = WORKTREE_BASE / session_id
    session_dir.mkdir(parents=True, exist_ok=True)
    
    base_worktree = session_dir / "base"
    head_worktree = session_dir / "head"
    
    # Create worktrees
    try:
        # Base worktree
        if base_worktree.exists():
            shutil.rmtree(base_worktree)
        _run_git(["worktree", "add", str(base_worktree), base_sha], cwd=repo_path)
        
        # Head worktree
        if head_worktree.exists():
            shutil.rmtree(head_worktree)
        _run_git(["worktree", "add", str(head_worktree), head_sha], cwd=repo_path)
        
    except Exception as e:
        # Clean up on failure
        if session_dir.exists():
            shutil.rmtree(session_dir, ignore_errors=True)
        # Remove worktree references from git
        _run_git(["worktree", "prune"], cwd=repo_path, check=False)
        raise GitError(f"Failed to create worktrees: {e}")
    
    # Store session
    session = {
        "session_id": session_id,
        "repo_path": repo_path,
        "base_ref": base_ref,
        "head_ref": head_ref,
        "base_sha": base_sha,
        "head_sha": head_sha,
        "base_worktree": str(base_worktree.absolute()),
        "head_worktree": str(head_worktree.absolute()),
    }
    _sessions[session_id] = session
    
    return session


def get_diff(session_id: str) -> Dict:
    """
    Get diff between base and head for a session.
    
    Returns:
        {
            "changed_files": [
                {"path": "path/to/file.py", "status": "M" | "A" | "D"}
            ],
            "hunks": {
                "path/to/file.py": [
                    {"start_line": 10, "end_line": 15, "added": 5, "deleted": 3}
                ]
            }
        }
    """
    if session_id not in _sessions:
        raise GitError(f"Session not found: {session_id}")
    
    session = _sessions[session_id]
    repo_path = session["repo_path"]
    base_sha = session["base_sha"]
    head_sha = session["head_sha"]
    
    # Get list of changed files
    result = _run_git([
        "diff",
        "--name-status",
        f"{base_sha}..{head_sha}"
    ], cwd=repo_path)
    
    changed_files = []
    for line in result.stdout.strip().split('\n'):
        if line:
            parts = line.split('\t', 1)
            if len(parts) == 2:
                status, path = parts
                changed_files.append({"path": path, "status": status})
    
    # Get detailed diff with unified=0 for precise line ranges
    result = _run_git([
        "diff",
        "--unified=0",
        f"{base_sha}..{head_sha}"
    ], cwd=repo_path)
    
    # Parse hunks
    hunks: Dict[str, List[Dict]] = {}
    current_file = None
    
    for line in result.stdout.split('\n'):
        # Track current file
        if line.startswith('diff --git'):
            current_file = None
        elif line.startswith('+++'):
            # Extract file path: "+++ b/path/to/file.py"
            match = re.match(r'\+\+\+ b/(.*)', line)
            if match:
                current_file = match.group(1)
                if current_file not in hunks:
                    hunks[current_file] = []
        elif line.startswith('@@') and current_file:
            # Parse hunk header: @@ -10,3 +12,5 @@
            match = re.match(r'@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@', line)
            if match:
                old_start = int(match.group(1))
                old_count = int(match.group(2) or 1)
                new_start = int(match.group(3))
                new_count = int(match.group(4) or 1)
                
                hunks[current_file].append({
                    "old_start": old_start,
                    "old_count": old_count,
                    "new_start": new_start,
                    "new_count": new_count,
                    "start_line": new_start,
                    "end_line": new_start + new_count - 1 if new_count > 0 else new_start,
                })
    
    return {
        "changed_files": changed_files,
        "hunks": hunks
    }


def cleanup_session(session_id: str) -> bool:
    """
    Remove worktrees and cleanup session.
    
    Returns:
        True if successful, False otherwise
    """
    if session_id not in _sessions:
        return False
    
    session = _sessions[session_id]
    repo_path = session["repo_path"]
    
    # Remove worktrees
    session_dir = WORKTREE_BASE / session_id
    if session_dir.exists():
        try:
            shutil.rmtree(session_dir)
        except Exception:
            pass
    
    # Prune worktree references in git
    try:
        _run_git(["worktree", "prune"], cwd=repo_path, check=False)
    except Exception:
        pass
    
    # Remove from sessions
    del _sessions[session_id]
    
    return True


def get_session(session_id: str) -> Optional[Dict]:
    """Get session info by ID."""
    return _sessions.get(session_id)


def get_file_content(session_id: str, side: str, file_path: str) -> str:
    """
    Get file content from a worktree with path traversal protection.
    
    Args:
        session_id: Session identifier
        side: "base" or "head"
        file_path: Relative path to file within worktree
        
    Returns:
        File content as string
        
    Raises:
        GitError: If session not found or path is invalid
        FileNotFoundError: If file doesn't exist
    """
    if session_id not in _sessions:
        raise GitError(f"Session not found: {session_id}")
    
    session = _sessions[session_id]
    worktree_root = Path(session[f"{side}_worktree"])
    
    # Security: resolve to absolute path and verify it's within worktree
    requested_path = worktree_root / file_path
    try:
        resolved_path = requested_path.resolve()
    except Exception as e:
        raise GitError(f"Invalid path: {e}")
    
    # Check that resolved path is within worktree root
    try:
        resolved_path.relative_to(worktree_root.resolve())
    except ValueError:
        raise GitError(f"Path traversal detected: {file_path}")
    
    # Read file
    if not resolved_path.exists():
        raise FileNotFoundError(f"File not found: {file_path}")
    
    if not resolved_path.is_file():
        raise GitError(f"Not a file: {file_path}")
    
    return resolved_path.read_text(encoding='utf-8', errors='replace')


def get_changed_symbols(session_id: str) -> Dict:
    """
    Get changed symbols (functions/classes) for a session.
    
    Returns:
        {
            "changed_files": [
                {
                    "path": "path/to/file.py",
                    "status": "M" | "A" | "D",
                    "changed_symbols": [
                        {
                            "name": "function_name",
                            "qualified_name": "Class.method_name",
                            "kind": "function" | "class" | "method",
                            "start_line": 10,
                            "end_line": 20,
                            "change_type": "modified" | "added" | "deleted"
                        }
                    ]
                }
            ]
        }
    """
    from .symbols import extract_symbols, map_lines_to_symbols, classify_symbol_change
    
    if session_id not in _sessions:
        raise GitError(f"Session not found: {session_id}")
    
    session = _sessions[session_id]
    
    # Get diff info
    diff_data = get_diff(session_id)
    
    result = {"changed_files": []}
    
    for file_info in diff_data["changed_files"]:
        file_path = file_info["path"]
        status = file_info["status"]
        
        changed_symbols_data = []
        
        # Symbol extraction (currently Python only)
        if file_path.endswith('.py'):
            try:
                # Get file content from both sides
                base_content = None
                head_content = None
                
                if status != 'A':  # Not added (exists in base)
                    try:
                        base_content = get_file_content(session_id, 'base', file_path)
                    except:
                        pass
                
                if status != 'D':  # Not deleted (exists in head)
                    try:
                        head_content = get_file_content(session_id, 'head', file_path)
                    except:
                        pass
                
                # Extract symbols from both versions
                base_symbols = extract_symbols(base_content) if base_content else []
                head_symbols = extract_symbols(head_content) if head_content else []
                
                # Get changed line ranges from hunks
                changed_lines = []
                if file_path in diff_data["hunks"]:
                    for hunk in diff_data["hunks"][file_path]:
                        # Add all lines in the new range
                        for line in range(hunk["new_start"], hunk["new_start"] + hunk["new_count"]):
                            changed_lines.append(line)
                
                # Map changed lines to symbols in head version
                if head_symbols and changed_lines:
                    affected_symbols = map_lines_to_symbols(head_symbols, changed_lines)
                    
                    for symbol in affected_symbols:
                        change_type = classify_symbol_change(
                            base_symbols,
                            head_symbols,
                            symbol.qualified_name
                        )
                        
                        changed_symbols_data.append({
                            **symbol.to_dict(),
                            "change_type": change_type
                        })
                
                # For deleted files, mark all symbols as deleted
                elif status == 'D' and base_symbols:
                    for symbol in base_symbols:
                        changed_symbols_data.append({
                            **symbol.to_dict(),
                            "change_type": "deleted"
                        })
                
                # For added files, mark all symbols as added
                elif status == 'A' and head_symbols:
                    for symbol in head_symbols:
                        changed_symbols_data.append({
                            **symbol.to_dict(),
                            "change_type": "added"
                        })
            
            except Exception as e:
                # If symbol extraction fails, just skip symbols for this file
                pass
        
        result["changed_files"].append({
            "path": file_path,
            "status": status,
            "changed_symbols": changed_symbols_data
        })
    
    return result

