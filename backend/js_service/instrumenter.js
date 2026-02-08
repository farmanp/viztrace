const parser = require('@babel/parser');
const traverse = require('@babel/traverse').default;
const generate = require('@babel/generator').default;
const t = require('@babel/types');

// Marker to identify our trace calls
const TRACE_MARKER = '__instrumented__';

/**
 * Check if a node is our injected trace call
 */
function isTraceCall(node) {
  return (
    t.isExpressionStatement(node) &&
    t.isCallExpression(node.expression) &&
    t.isIdentifier(node.expression.callee) &&
    node.expression.callee.name === '__trace'
  );
}

/**
 * Create a trace call expression statement
 */
function createTraceCall(type, line, fnName, localsProps, extras = {}) {
  const properties = [
    t.objectProperty(t.identifier('type'), t.stringLiteral(type)),
    t.objectProperty(t.identifier('line'), t.numericLiteral(line)),
    t.objectProperty(t.identifier('fn'), t.stringLiteral(fnName)),
    t.objectProperty(t.identifier('locals'), t.objectExpression(localsProps)),
  ];

  for (const [key, value] of Object.entries(extras)) {
    if (value !== undefined) {
      properties.push(t.objectProperty(t.identifier(key), value));
    }
  }

  return t.expressionStatement(
    t.callExpression(t.identifier('__trace'), [t.objectExpression(properties)])
  );
}

/**
 * Get parameter names from a function's params array
 */
function getParamNames(params) {
  return params
    .map((p) => {
      if (t.isIdentifier(p)) return p.name;
      if (t.isAssignmentPattern(p) && t.isIdentifier(p.left)) return p.left.name;
      if (t.isRestElement(p) && t.isIdentifier(p.argument)) return p.argument.name;
      return null;
    })
    .filter(Boolean);
}

/**
 * Instrument JavaScript code to add trace calls for step-through execution.
 */
function instrument(code) {
  let ast;
  try {
    ast = parser.parse(code, {
      sourceType: 'script',
      plugins: ['classProperties', 'optionalChaining', 'nullishCoalescingOperator'],
    });
  } catch (error) {
    return {
      success: false,
      error: { message: error.message, line: error.loc?.line, column: error.loc?.column },
    };
  }

  // First pass: collect all block statements and their positions
  const modifications = [];

  traverse(ast, {
    // Handle function declarations
    FunctionDeclaration(path) {
      if (!t.isBlockStatement(path.node.body)) return;

      const fnName = path.node.id?.name || 'anonymous';
      const line = path.node.loc?.start?.line || 0;
      const paramNames = getParamNames(path.node.params);

      const localsProps = paramNames.map((name) =>
        t.objectProperty(t.identifier(name), t.identifier(name), false, true)
      );

      const traceCall = createTraceCall('call', line, fnName, localsProps);
      path.node.body.body.unshift(traceCall);
    },

    // Handle arrow functions and function expressions
    VariableDeclarator(path) {
      const init = path.node.init;
      if (!init) return;
      if (!t.isArrowFunctionExpression(init) && !t.isFunctionExpression(init)) return;

      const fnName = path.node.id?.name || 'anonymous';
      const line = init.loc?.start?.line || 0;
      const paramNames = getParamNames(init.params);

      const localsProps = paramNames.map((name) =>
        t.objectProperty(t.identifier(name), t.identifier(name), false, true)
      );

      // Convert expression body to block if needed
      if (t.isArrowFunctionExpression(init) && !t.isBlockStatement(init.body)) {
        init.body = t.blockStatement([t.returnStatement(init.body)]);
      }

      if (t.isBlockStatement(init.body)) {
        const traceCall = createTraceCall('call', line, fnName, localsProps);
        init.body.body.unshift(traceCall);
      }
    },
  });

  // Second pass: add line traces to block statements (avoid infinite loop by iterating manually)
  traverse(ast, {
    BlockStatement(path) {
      // Get the function name from parent
      let fnName = '__main__';
      let parent = path.parentPath;
      while (parent) {
        if (t.isFunctionDeclaration(parent.node) && parent.node.id?.name) {
          fnName = parent.node.id.name;
          break;
        }
        if (t.isVariableDeclarator(parent.node) && parent.node.id?.name) {
          fnName = parent.node.id.name;
          break;
        }
        parent = parent.parentPath;
      }

      // Process statements in reverse to avoid index issues
      const body = path.node.body;
      const newBody = [];

      for (let i = 0; i < body.length; i++) {
        const stmt = body[i];

        // Skip our own trace calls
        if (isTraceCall(stmt)) {
          newBody.push(stmt);
          continue;
        }

        // Skip block statements, function declarations
        if (t.isBlockStatement(stmt) || t.isFunctionDeclaration(stmt) || t.isEmptyStatement(stmt)) {
          newBody.push(stmt);
          continue;
        }

        const line = stmt.loc?.start?.line || 0;
        if (line === 0) {
          newBody.push(stmt);
          continue;
        }

        // Create trace call for this line
        const traceCall = createTraceCall('line', line, fnName, []);
        newBody.push(traceCall);
        newBody.push(stmt);
      }

      path.node.body = newBody;
    },
  });

  try {
    const output = generate(ast, { retainLines: true }, code);
    return { success: true, code: output.code };
  } catch (error) {
    return { success: false, error: { message: error.message } };
  }
}

module.exports = { instrument };
