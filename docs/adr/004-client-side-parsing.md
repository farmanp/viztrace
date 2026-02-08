# ADR-004: Client-Side Parsing with Tree-sitter WASM

## Status

Accepted

## Context

VizTrace needs to parse source code for several purposes:

1. **Syntax highlighting**: Real-time colorization in the Monaco editor
2. **AST visualization**: Displaying the abstract syntax tree as a graph
3. **Error detection**: Identifying syntax errors before execution
4. **Code navigation**: Jump-to-definition, find references, symbol outline

We evaluated several approaches:

| Approach | Pros | Cons |
|----------|------|------|
| Server-side parsing | Consistent with execution, simple frontend | Network latency, server load |
| Monaco built-in | Already integrated, zero setup | Limited language support, no AST access |
| Tree-sitter WASM | Fast, accurate, full AST, many languages | Larger bundle, WASM complexity |
| Language-specific parsers | Native accuracy | Multiple implementations, maintenance burden |

Key requirements:
- **Real-time performance**: Parsing must complete in <50ms for responsive highlighting
- **AST access**: We need the full tree for visualization, not just tokens
- **Multi-language**: Must work for all 7 supported languages
- **Offline capability**: Should work without server connection

## Decision

We will use **Tree-sitter compiled to WebAssembly** for all client-side parsing needs.

### Implementation

```typescript
// Initialize Tree-sitter with language grammars
import Parser from 'web-tree-sitter';

const parser = new Parser();
await Parser.init();

// Load language grammar
const Python = await Parser.Language.load('/grammars/tree-sitter-python.wasm');
parser.setLanguage(Python);

// Parse code
const tree = parser.parse(sourceCode);

// Access AST nodes
function traverseAST(node: Parser.SyntaxNode) {
  console.log(node.type, node.startPosition, node.endPosition);
  for (const child of node.children) {
    traverseAST(child);
  }
}
```

### Grammar Files

We bundle Tree-sitter grammars for all supported languages:

```
public/grammars/
├── tree-sitter-python.wasm    (~150KB)
├── tree-sitter-javascript.wasm (~200KB)
├── tree-sitter-java.wasm      (~300KB)
├── tree-sitter-cpp.wasm       (~400KB)
├── tree-sitter-go.wasm        (~200KB)
├── tree-sitter-rust.wasm      (~350KB)
└── tree-sitter-c.wasm         (~150KB)
```

### Integration Points

1. **Monaco Editor**: Custom tokenizer using Tree-sitter output
2. **AST Graph**: Convert Tree-sitter nodes to Cytoscape elements
3. **Error Display**: Tree-sitter ERROR nodes become red squiggles
4. **Incremental Parsing**: Use Tree-sitter's edit API for fast re-parsing

## Consequences

### Positive

- **Instant feedback**: Parsing happens in <10ms for typical files, enabling real-time syntax highlighting and error detection without server round-trips.

- **Accurate parsing**: Tree-sitter uses the same grammars used by major editors (VS Code via TextMate scopes derived from Tree-sitter, Neovim, Helix). Syntax highlighting matches user expectations.

- **Full AST access**: We get a complete, queryable syntax tree, not just tokens. This enables our AST visualization feature without a separate parsing step.

- **Incremental updates**: Tree-sitter's edit API allows O(log n) re-parsing on keystroke, keeping the UI responsive even for large files.

- **Offline support**: All parsing works without network access, enabling a potential offline mode for the entire application.

- **Consistency**: The same parser handles highlighting, AST visualization, and error detection, ensuring they never disagree.

### Negative

- **Larger initial bundle**: The Tree-sitter WASM runtime is ~200KB, plus grammar files averaging ~250KB each. With lazy loading, initial load is ~400KB additional.

- **WASM complexity**: WASM modules require async initialization and have different debugging characteristics than pure JavaScript.

- **Grammar maintenance**: When language grammars update (e.g., new Python syntax), we must rebuild and deploy new WASM files.

- **Memory usage**: Tree-sitter maintains the full syntax tree in memory. For very large files (>100KB), this can be significant.

- **Not execution-accurate**: Tree-sitter parses syntax, not semantics. The AST visualization shows the static structure, which may differ from how the runtime interprets the code.

### Neutral

- **Lazy loading**: Grammars are loaded on-demand when a language is selected, reducing initial load time.

- **Worker thread**: Heavy parsing can optionally run in a Web Worker to avoid blocking the main thread.

- **Caching**: Parsed trees are cached and only incrementally updated, minimizing redundant work.

## Performance Characteristics

| Operation | Typical Time | Maximum |
|-----------|-------------|---------|
| Initial parse (500 lines) | 5-10ms | 50ms |
| Incremental edit | 1-3ms | 10ms |
| Full AST traversal | 2-5ms | 20ms |
| Grammar load | 50-100ms | 200ms |

## Related Decisions

- [ADR-001: Polyglot Architecture](001-polyglot-architecture.md)
- [ADR-005: Client-Side Python Execution via Pyodide](005-pyodide-client-execution.md)
