# Architecture Decision Records

This directory contains Architecture Decision Records (ADRs) for VizTrace, documenting significant architectural decisions made during the project's development.

## What is an ADR?

An Architecture Decision Record captures an important architectural decision along with its context and consequences. ADRs help new team members understand why certain decisions were made and provide a historical record of the project's evolution.

## ADR Index

| ID | Title | Status | Date |
|----|-------|--------|------|
| [ADR-001](001-polyglot-architecture.md) | Polyglot Architecture | Accepted | 2026-02-07 |
| [ADR-002](002-trace-event-format.md) | Standardized Trace Event Format | Accepted | 2026-02-07 |
| [ADR-003](003-language-service-isolation.md) | Language Service Isolation | Accepted | 2026-02-07 |
| [ADR-004](004-client-side-parsing.md) | Client-Side Parsing with Tree-sitter WASM | Accepted | 2026-02-07 |
| [ADR-005](005-pyodide-client-execution.md) | Client-Side Python Execution via Pyodide | Accepted | 2026-02-07 |
| [ADR-006](006-security-sandboxing.md) | Security Sandboxing Model | Accepted | 2026-02-07 |

## ADR Template

When creating a new ADR, use the following template:

```markdown
# ADR-XXX: Title

## Status

Proposed | Accepted | Deprecated | Superseded by [ADR-XXX](XXX-title.md)

## Context

What is the issue that we're seeing that is motivating this decision or change?

## Decision

What is the change that we're proposing and/or doing?

## Consequences

What becomes easier or more difficult to do because of this change?
```

## Statuses

- **Proposed**: The decision is under discussion
- **Accepted**: The decision has been accepted and is being implemented
- **Deprecated**: The decision is no longer relevant
- **Superseded**: The decision has been replaced by a newer ADR
