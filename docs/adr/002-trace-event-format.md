# ADR-002: Standardized Trace Event Format

## Status

Accepted

## Context

With the decision to support multiple languages (see [ADR-001](001-polyglot-architecture.md)), we needed a common data format that all language tracers would emit. This format must:

1. **Capture execution state**: Record what's happening at each step of execution
2. **Support visualization**: Provide enough information for all our visualization modes (AST, Call Graph, HashMap, Array, Trace Table)
3. **Be language-agnostic**: Work for interpreted and compiled languages alike
4. **Handle complex data**: Represent nested data structures, references, and language-specific constructs
5. **Be performant**: Minimize serialization overhead during tracing

We considered several approaches:

- **Language-specific formats**: Each tracer emits its native format, frontend adapts
- **Minimal common format**: Only essential fields, language-specific extensions
- **Rich common format**: Comprehensive schema covering all visualization needs

## Decision

We adopt a standardized TraceEvent format with the following core schema:

```typescript
interface TraceEvent {
  type: 'line' | 'call' | 'return' | 'exception' | 'stdout' | 'stderr';
  line: number;
  function: string | null;
  locals: Record<string, SerializedValue>;
  value?: SerializedValue;  // For return events
  timestamp?: number;       // Optional, for performance analysis
  depth?: number;          // Call stack depth
}

interface SerializedValue {
  type: string;            // 'int', 'str', 'list', 'dict', 'object', etc.
  value: any;              // The actual value or representation
  id?: string;             // Unique ID for reference tracking
  ref?: string;            // Reference to another value by ID
  language_info?: object;  // Language-specific metadata
}
```

### Event Types

- **line**: Execution reached a new line
- **call**: Function/method call initiated
- **return**: Function/method returned (includes return value)
- **exception**: Exception/error raised
- **stdout/stderr**: Output captured

### Serialization Rules

1. **Primitives**: Serialize directly (`{type: 'int', value: 42}`)
2. **Collections**: Serialize with nested values (`{type: 'list', value: [...]}`)
3. **Objects**: Serialize fields with type info (`{type: 'object', class: 'Node', value: {...}}`)
4. **References**: Use `id` and `ref` for circular structures
5. **Large values**: Truncate with indicator (`{type: 'list', value: [...], truncated: true}`)

### Language-Specific Extensions

Each language can add metadata in the `language_info` field:

```typescript
// Rust ownership example
{
  type: 'object',
  value: {...},
  language_info: {
    ownership: 'owned',
    lifetime: "'a",
    mutable: true
  }
}

// C pointer example
{
  type: 'pointer',
  value: '0x7fff5fbff8c0',
  language_info: {
    target_type: 'int',
    is_null: false,
    heap_allocated: true
  }
}
```

## Consequences

### Positive

- **Universal visualization**: The frontend can render any language's trace without modification. HashMapView works identically for Python dicts, Java HashMaps, and Rust HashMaps.

- **Simplified frontend**: No need for language-specific parsing or rendering logic in the React components.

- **Easy comparison**: Users can compare traces from different languages with identical structure, making it easier to understand language differences.

- **Extensible**: The `language_info` field allows language-specific features without breaking the core schema.

- **Testable**: We can create mock traces for testing visualizations without running actual code.

### Negative

- **Serialization overhead**: Complex objects require recursive serialization, which can slow down tracing for large data structures.

- **Information loss**: Some language-specific nuances may not map cleanly to the common format (e.g., Python's descriptor protocol, JavaScript's prototype chain).

- **Schema evolution**: Changes to the core schema require updates to all 7 language tracers.

- **Size concerns**: Traces can become large for programs with many steps or large data structures. We mitigate this with truncation and streaming.

### Neutral

- **Versioning**: We include a schema version in the trace metadata to handle future evolution.

- **Optional fields**: Many fields are optional, allowing simpler tracers to omit information they can't provide.

## Examples

### Python Dictionary

```json
{
  "type": "line",
  "line": 5,
  "function": "main",
  "locals": {
    "data": {
      "type": "dict",
      "value": {
        "name": {"type": "str", "value": "Alice"},
        "age": {"type": "int", "value": 30}
      }
    }
  }
}
```

### Java ArrayList

```json
{
  "type": "line",
  "line": 12,
  "function": "processItems",
  "locals": {
    "items": {
      "type": "object",
      "class": "ArrayList",
      "value": [
        {"type": "int", "value": 1},
        {"type": "int", "value": 2},
        {"type": "int", "value": 3}
      ]
    }
  }
}
```

### C Pointer

```json
{
  "type": "line",
  "line": 8,
  "function": "swap",
  "locals": {
    "ptr": {
      "type": "pointer",
      "value": "0x7fff5fbff8c0",
      "language_info": {
        "target_type": "int",
        "dereferenced_value": {"type": "int", "value": 42}
      }
    }
  }
}
```

## Related Decisions

- [ADR-001: Polyglot Architecture](001-polyglot-architecture.md)
- [ADR-003: Language Service Isolation](003-language-service-isolation.md)
