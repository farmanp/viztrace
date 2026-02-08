# ADR-006: Security Sandboxing Model

## Status

Accepted

## Context

VizTrace executes arbitrary user-submitted code, which presents significant security challenges:

1. **Code execution risks**: Users can submit malicious code attempting to:
   - Access the filesystem (read secrets, modify system files)
   - Make network requests (exfiltrate data, attack other systems)
   - Consume excessive resources (denial of service)
   - Escape the sandbox (container breakout)
   - Mine cryptocurrency or run botnets

2. **Multi-language complexity**: Each of our 7 supported languages has different attack vectors:
   - Python: `os.system()`, `subprocess`, `socket`
   - JavaScript: `child_process`, `fs`, `net`
   - C/C++: Direct memory access, system calls
   - Java: Reflection, class loaders, native code

3. **Availability requirements**: Security measures must not prevent legitimate educational use cases.

We evaluated existing solutions:

| Solution | Security | Flexibility | Complexity |
|----------|----------|-------------|------------|
| Docker alone | Medium | High | Low |
| gVisor/Kata | High | Medium | High |
| seccomp + namespaces | High | Low | High |
| Language-level restrictions | Medium | Language-dependent | Medium |
| Firecracker microVMs | Very High | Medium | Very High |

## Decision

We implement a **defense-in-depth security model** with multiple layers:

### Layer 1: Container Isolation (Docker)

Each language service runs in a Docker container with:

```dockerfile
FROM python:3.11-slim

# Non-root user
RUN useradd -m -s /bin/bash executor
USER executor

# Read-only filesystem (except /tmp)
# Configured in docker-compose.yml
```

```yaml
# docker-compose.yml
services:
  python-service:
    read_only: true
    tmpfs:
      - /tmp:size=50M,mode=1777
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
```

### Layer 2: Resource Limits

```yaml
services:
  python-service:
    deploy:
      resources:
        limits:
          cpus: '0.5'
          memory: 256M
        reservations:
          cpus: '0.1'
          memory: 64M
    ulimits:
      nproc: 50
      nofile: 100
```

### Layer 3: Network Isolation

```yaml
networks:
  tracer-internal:
    internal: true  # No external network access

services:
  python-service:
    networks:
      - tracer-internal
    # No access to host network or internet
```

### Layer 4: Execution Timeouts

```python
# runtime/safe_runner.py
import signal
import subprocess

def execute_with_timeout(code: str, timeout_seconds: int = 10):
    process = subprocess.Popen(
        ['python', '-c', code],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE
    )

    try:
        stdout, stderr = process.communicate(timeout=timeout_seconds)
        return stdout, stderr, process.returncode
    except subprocess.TimeoutExpired:
        process.kill()
        raise ExecutionTimeout(f"Code execution exceeded {timeout_seconds}s limit")
```

### Layer 5: Language-Level Restrictions

For interpreted languages, we restrict available modules and builtins:

```python
# Python restricted builtins
ALLOWED_BUILTINS = {
    'abs', 'all', 'any', 'bin', 'bool', 'chr', 'dict', 'divmod',
    'enumerate', 'filter', 'float', 'format', 'frozenset', 'hash',
    'hex', 'int', 'isinstance', 'issubclass', 'iter', 'len', 'list',
    'map', 'max', 'min', 'next', 'oct', 'ord', 'pow', 'print',
    'range', 'repr', 'reversed', 'round', 'set', 'slice', 'sorted',
    'str', 'sum', 'tuple', 'type', 'zip'
}

BLOCKED_MODULES = {
    'os', 'subprocess', 'socket', 'requests', 'urllib',
    'shutil', 'pathlib', 'sys', 'importlib', 'ctypes',
    'multiprocessing', 'threading', 'signal', 'pty', 'fcntl'
}
```

### Layer 6: Output Limits

```python
MAX_TRACE_EVENTS = 10000
MAX_STDOUT_SIZE = 1_000_000  # 1MB
MAX_VARIABLE_SIZE = 100_000  # 100KB per variable

def serialize_with_limits(value, max_depth=10, max_items=1000):
    """Serialize value with size limits to prevent memory exhaustion."""
    if depth > max_depth:
        return {'type': 'truncated', 'reason': 'max_depth'}
    # ... truncation logic
```

### Layer 7: Monitoring and Alerting

```python
# Prometheus metrics
execution_duration = Histogram(
    'execution_duration_seconds',
    'Time spent executing user code',
    buckets=[0.1, 0.5, 1.0, 2.0, 5.0, 10.0]
)

security_violations = Counter(
    'security_violations_total',
    'Number of security violations detected',
    ['type', 'language']
)
```

## Consequences

### Positive

- **Defense in depth**: Multiple independent layers mean a single bypass doesn't compromise the system.

- **Container isolation**: Even if Python code escapes our restrictions, Docker prevents system access.

- **Resource protection**: Memory and CPU limits prevent denial-of-service attacks.

- **Network isolation**: No data exfiltration possible; user code cannot reach the internet.

- **Auditability**: Each layer can be independently tested and verified.

- **User transparency**: Users understand the restrictions through clear error messages.

### Negative

- **Reduced functionality**: Some legitimate use cases are blocked:
  - File I/O (can't read/write files)
  - Network requests (can't fetch URLs)
  - System commands (can't run shell commands)
  - Threading (limited parallel execution)

- **Complexity**: 7 layers of security require careful maintenance and testing.

- **Performance overhead**: Container startup, seccomp filters, and monitoring add latency.

- **False positives**: Some safe operations may be incorrectly blocked (e.g., `os.path.join`).

- **Maintenance burden**: Security requires constant vigilance and updates.

### Neutral

- **Escape hatch**: We may offer a "trusted execution" mode for self-hosted deployments.

- **Allowlist evolution**: We regularly review and expand allowed modules based on user feedback.

## Restricted Operations by Language

| Operation | Python | JavaScript | Java | C/C++ |
|-----------|--------|------------|------|-------|
| File read | Blocked | Blocked | Blocked | Blocked |
| File write | Blocked | Blocked | Blocked | Blocked |
| Network | Blocked | Blocked | Blocked | Blocked |
| Process spawn | Blocked | Blocked | Blocked | Blocked |
| System calls | N/A | N/A | Blocked | Blocked |
| Reflection | Partial | Full | Blocked | N/A |
| Eval/exec | Blocked | Blocked | Blocked | N/A |

## Related Decisions

- [ADR-003: Language Service Isolation](003-language-service-isolation.md)
- [ADR-005: Client-Side Python Execution via Pyodide](005-pyodide-client-execution.md)
