# ADR-001: Polyglot Architecture

## Status

Accepted

## Context

VizTrace is an educational tool designed to help students and developers understand code execution through visualization. The initial implementation focused on Python, but our user research revealed several important insights:

1. **Educational diversity**: Computer science curricula use different languages - Python for introductory courses, Java and C++ for data structures, JavaScript for web development, Go and Rust for systems programming.

2. **Conceptual transfer**: Students benefit from seeing how the same algorithm behaves across different languages, reinforcing that concepts transcend syntax.

3. **Market demand**: Existing tools like Python Tutor are language-specific, creating an opportunity for a unified multi-language visualization platform.

4. **Technical challenge**: Each language has different execution models, debugging interfaces, and runtime characteristics.

We needed to decide whether to:
- Remain Python-only with deep integration
- Support a fixed set of languages with a common abstraction
- Create an extensible plugin system for arbitrary languages

## Decision

We will support **7 languages** (Python, JavaScript, Java, C++, Go, Rust, C) with a consistent visualization experience powered by a standardized TraceEvent format.

The architecture consists of:

1. **Unified Frontend**: A single React application that renders visualizations agnostic to the source language. The UI adapts to language-specific features (e.g., pointer visualization for C/C++, ownership annotations for Rust) but uses the same core components.

2. **Language Tracers**: Each language has a dedicated tracer that instruments code execution and emits TraceEvents. These tracers use language-native debugging facilities:
   - Python: `sys.settrace`
   - JavaScript: V8 Inspector Protocol
   - Java: JVMTI/JDWP
   - C/C++: GDB/LLDB Machine Interface
   - Go: Delve API
   - Rust: LLDB with Rust extensions

3. **Common TraceEvent Schema**: All tracers output events in the same JSON format, enabling the frontend to visualize any language without modification.

4. **Language Services**: Backend services that handle compilation (for compiled languages), execution, and tracing, each running in isolated containers.

## Consequences

### Positive

- **Unified learning experience**: Students can compare Python and Java implementations of the same algorithm side-by-side with identical visualizations.

- **Shared visualization investment**: Every improvement to HashMapView, ArrayView, or GraphView benefits all 7 languages simultaneously.

- **Reduced frontend complexity**: The frontend doesn't need language-specific rendering logic; it only needs to handle the TraceEvent format.

- **Educational completeness**: We can support the full range of languages used in CS education, from introductory Python to systems-level Rust.

### Negative

- **Significant backend complexity**: Each language requires a dedicated tracer implementation, Docker container, and maintenance burden.

- **Varying trace fidelity**: Some languages provide richer debugging information than others. C/C++ memory visualization requires more work than Python dict visualization.

- **Increased testing surface**: We must test the same algorithms across 7 languages to ensure consistent behavior.

- **Slower initial development**: Supporting 7 languages from the start requires more upfront investment than a Python-only solution.

### Neutral

- **Language-specific features**: Some visualizations only make sense for certain languages (e.g., ownership for Rust, GIL for Python). We handle these as optional extensions to the base TraceEvent format.

- **Performance characteristics**: Different languages will have different tracing overhead. Compiled languages generally have lower overhead than interpreted ones.

## Related Decisions

- [ADR-002: Standardized Trace Event Format](002-trace-event-format.md)
- [ADR-003: Language Service Isolation](003-language-service-isolation.md)
