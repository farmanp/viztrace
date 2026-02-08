# Contributing to VizTrace

Thank you for your interest in contributing to VizTrace! This document provides guidelines and instructions for contributing.

## Code of Conduct

Be respectful, inclusive, and constructive. We're all here to learn and build something useful together.

## Getting Started

### Development Environment

1. **Fork and clone** the repository
2. **Install dependencies**:
   ```bash
   # Frontend
   npm install

   # Backend
   cd backend
   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

3. **Start development servers**:
   ```bash
   # Terminal 1: Frontend
   npm run dev

   # Terminal 2: Backend
   cd backend && source venv/bin/activate
   uvicorn main:app --reload --port 8000
   ```

### Project Structure

```
viztrace/
├── src/                    # React TypeScript frontend
│   ├── components/         # React components
│   ├── parsers/           # Tree-sitter WASM integration
│   ├── runtimes/          # Client-side runtimes (Pyodide)
│   ├── api.ts             # Backend API client
│   ├── types.ts           # TypeScript interfaces
│   └── App.tsx            # Main application component
├── backend/               # Python FastAPI backend
│   ├── main.py            # FastAPI app and endpoints
│   ├── analysis/          # Static analysis modules
│   │   ├── ast_graph.py   # AST to graph conversion
│   │   ├── call_graph.py  # Function call analysis
│   │   └── complexity.py  # O(n) estimation
│   ├── runtime/           # Python execution
│   │   └── safe_runner.py # Sandboxed execution
│   ├── js_service/        # Node.js service
│   ├── go_service/        # Go service
│   ├── java_service/      # Java service
│   ├── rust_service/      # Rust service
│   └── cpp_service/       # C++ GDB service
└── docs/                  # Documentation
```

## How to Contribute

### Reporting Bugs

1. **Search existing issues** to avoid duplicates
2. **Create a new issue** with:
   - Clear title describing the bug
   - Steps to reproduce
   - Expected vs actual behavior
   - Code sample if applicable
   - Browser/OS/Node version

### Suggesting Features

1. **Open a discussion** or issue
2. Describe the use case and motivation
3. Propose a solution if you have one

### Submitting Pull Requests

1. **Create a branch** from `main`:
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. **Make your changes** following our coding standards

3. **Test your changes**:
   ```bash
   # Frontend type check
   npx tsc --noEmit

   # Backend syntax check
   cd backend && python3 -m py_compile main.py
   ```

4. **Commit with clear messages**:
   ```bash
   git commit -m "Add feature: description of what it does"
   ```

5. **Push and create a PR**:
   ```bash
   git push origin feature/your-feature-name
   ```

6. **Fill out the PR template** with:
   - What changed and why
   - How to test
   - Screenshots if UI changes

## Coding Standards

### TypeScript (Frontend)

- Use TypeScript strict mode
- Define interfaces in `types.ts`
- Use functional components with hooks
- Keep components focused and small

```typescript
// Good: Typed props, clear purpose
interface ButtonProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export function Button({ label, onClick, disabled = false }: ButtonProps) {
  return (
    <button onClick={onClick} disabled={disabled}>
      {label}
    </button>
  );
}
```

### Python (Backend)

- Use type hints
- Follow PEP 8
- Use async/await for I/O operations
- Handle errors gracefully

```python
# Good: Typed, async, error handling
async def run_code(code: str, timeout: int = 2000) -> dict:
    """Execute code with timeout protection."""
    try:
        result = await execute_with_timeout(code, timeout)
        return {"success": True, "result": result}
    except TimeoutError:
        return {"success": False, "error": "Execution timed out"}
```

### Commit Messages

- Use present tense: "Add feature" not "Added feature"
- Be descriptive but concise
- Reference issues when applicable: "Fix #123: Handle empty input"

## Adding a New Language

To add execution support for a new language:

1. **Create a service directory**: `backend/<lang>_service/`

2. **Implement the tracer** that produces TraceEvents:
   ```json
   {
     "type": "line" | "call" | "return",
     "line": 123,
     "function": "functionName",
     "locals": {"var": "value"},
     "return_value": "value"
   }
   ```

3. **Add the endpoint** in `backend/main.py`

4. **Add the API function** in `src/api.ts`

5. **Update language config** in `src/parsers/languageConfig.ts`

6. **Add execution branch** in `src/App.tsx`

7. **Create a Dockerfile** if compilation is needed

8. **Update docker-compose.yml**

9. **Document** in `docs/language-services.md`

See [Language Services](docs/language-services.md) for detailed examples.

## Testing

### Manual Testing

1. Test each language with simple code
2. Test edge cases (empty input, syntax errors, infinite loops)
3. Test data structure visualization
4. Test playback controls

### What to Test

- **Parsing**: Code parses without errors
- **Execution**: Trace events are captured correctly
- **Variables**: Local variables serialize properly
- **Timeout**: Long-running code times out gracefully
- **Errors**: Error messages are clear and helpful

## Documentation

- Update docs when adding features
- Use clear, concise language
- Include code examples
- Keep the README.md up to date

## Questions?

- Open a GitHub Discussion
- Check existing issues and docs first

Thank you for contributing to VizTrace!
