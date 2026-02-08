# ADR-003: Language Service Isolation

## Status

Accepted

## Context

Supporting 7 programming languages (Python, JavaScript, Java, C++, Go, Rust, C) means managing 7 different runtime environments, each with distinct requirements:

| Language | Runtime/Compiler | Dependencies | Tracing Mechanism |
|----------|-----------------|--------------|-------------------|
| Python | CPython 3.11+ | stdlib | sys.settrace |
| JavaScript | Node.js 18+ | V8 Inspector | Inspector Protocol |
| Java | OpenJDK 17+ | JDK, build tools | JVMTI/JDWP |
| C++ | GCC/Clang, GDB | libc, libstdc++ | GDB/MI |
| Go | Go 1.21+ | Go toolchain | Delve |
| Rust | rustc, LLDB | cargo, std | LLDB |
| C | GCC/Clang, GDB | libc | GDB/MI |

We considered several deployment architectures:

1. **Monolithic**: Single container with all languages installed
2. **Microservices**: Separate container per language
3. **Serverless Functions**: Language execution as ephemeral functions
4. **Hybrid**: Core languages in monolith, complex ones isolated

## Decision

We will use a **microservices architecture** with separate Docker containers for each language runtime. Each language service:

1. **Runs in its own container** with only the dependencies needed for that language
2. **Exposes a common API** for code submission, execution, and trace retrieval
3. **Communicates via HTTP/gRPC** with the main API gateway
4. **Can scale independently** based on demand

### Container Specification

```yaml
# Example: Java Language Service
java-service:
  image: viztrace/java-tracer:latest
  build:
    context: ./services/java
    dockerfile: Dockerfile
  resources:
    limits:
      memory: 512M
      cpus: '0.5'
  environment:
    - TRACE_TIMEOUT=10s
    - MAX_TRACE_EVENTS=10000
  networks:
    - tracer-network
  healthcheck:
    test: ["CMD", "curl", "-f", "http://localhost:8080/health"]
    interval: 30s
```

### API Contract

Each language service implements:

```
POST /execute
  Request: { code: string, stdin?: string }
  Response: { trace: TraceEvent[], stdout: string, stderr: string, exitCode: number }

GET /health
  Response: { status: 'healthy' | 'degraded', version: string }

POST /validate
  Request: { code: string }
  Response: { valid: boolean, errors: SyntaxError[] }
```

### Orchestration

- **Kubernetes** for production deployment with auto-scaling
- **Docker Compose** for local development
- **API Gateway** (Kong/Traefik) for routing and rate limiting

## Consequences

### Positive

- **Strong isolation**: A crash or security issue in one language service doesn't affect others. A malicious C program can't escape to affect the Python service.

- **Independent scaling**: Popular languages (Python, JavaScript) can scale to more replicas while less-used ones (Rust, C) run fewer instances.

- **Simplified dependencies**: Each container has only what it needs. No conflicts between Java 17 and older Java versions, or between GCC and Clang.

- **Easy updates**: We can update the Rust compiler in the Rust service without touching any other service.

- **Language-specific optimization**: Each container can be tuned for its language (JVM heap size, Go GOMAXPROCS, etc.).

- **Clear ownership**: Each language service has a well-defined boundary, making it easier to maintain and test.

### Negative

- **Increased complexity**: Managing 7+ containers requires robust orchestration, monitoring, and deployment automation.

- **Higher resource usage**: Each container has base overhead (OS, runtime). A monolithic approach would share these resources.

- **Network latency**: Inter-service communication adds latency compared to in-process calls. Mitigated by keeping services co-located.

- **Deployment complexity**: Rolling out changes across 7 services requires careful coordination and version compatibility.

- **Local development burden**: Developers need Docker and significant disk space to run all services locally.

### Neutral

- **Shared base images**: We use multi-stage builds and shared base images to reduce total image size.

- **Service mesh optional**: We can add Istio/Linkerd later for advanced traffic management if needed.

## Infrastructure Diagram

```
                    ┌─────────────────┐
                    │   API Gateway   │
                    │  (Kong/Traefik) │
                    └────────┬────────┘
                             │
        ┌────────────────────┼────────────────────┐
        │                    │                    │
        ▼                    ▼                    ▼
┌───────────────┐  ┌───────────────┐  ┌───────────────┐
│ Python Service│  │ Java Service  │  │  JS Service   │
│   (Port 8001) │  │  (Port 8002)  │  │  (Port 8003)  │
└───────────────┘  └───────────────┘  └───────────────┘
        │                    │                    │
        ▼                    ▼                    ▼
┌───────────────┐  ┌───────────────┐  ┌───────────────┐
│  C++ Service  │  │  Go Service   │  │ Rust Service  │
│  (Port 8004)  │  │  (Port 8005)  │  │  (Port 8006)  │
└───────────────┘  └───────────────┘  └───────────────┘
                             │
                             ▼
                   ┌───────────────┐
                   │   C Service   │
                   │  (Port 8007)  │
                   └───────────────┘
```

## Related Decisions

- [ADR-001: Polyglot Architecture](001-polyglot-architecture.md)
- [ADR-006: Security Sandboxing Model](006-security-sandboxing.md)
