const parser = require('@babel/parser');

/**
 * Parse JavaScript or TypeScript code into a Babel AST.
 * @param {string} code - Source code to parse
 * @param {boolean} isTypeScript - Whether to parse as TypeScript
 * @returns {object} Babel AST
 */
function parse(code, isTypeScript = false) {
  const plugins = [
    'jsx',
    'classProperties',
    'classPrivateProperties',
    'classPrivateMethods',
    'optionalChaining',
    'nullishCoalescingOperator',
    'objectRestSpread',
  ];

  if (isTypeScript) {
    plugins.push('typescript');
  }

  try {
    const ast = parser.parse(code, {
      sourceType: 'module',
      plugins,
      errorRecovery: true,
    });
    return { success: true, ast };
  } catch (error) {
    return {
      success: false,
      error: {
        message: error.message,
        line: error.loc?.line,
        column: error.loc?.column,
      },
    };
  }
}

/**
 * Convert Babel AST to visualization-friendly graph format.
 * @param {object} ast - Babel AST
 * @returns {object} Graph with nodes and edges
 */
function astToGraph(ast) {
  const nodes = [];
  const edges = [];
  let nodeIdCounter = 0;

  const importantTypes = new Set([
    'Program',
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunctionExpression',
    'ClassDeclaration',
    'ClassMethod',
    'ForStatement',
    'ForInStatement',
    'ForOfStatement',
    'WhileStatement',
    'DoWhileStatement',
    'IfStatement',
    'SwitchStatement',
    'TryStatement',
    'CatchClause',
    'CallExpression',
    'VariableDeclaration',
    'AssignmentExpression',
    'ReturnStatement',
    'ThrowStatement',
  ]);

  function getNodeId(node) {
    const line = node.loc?.start?.line || 0;
    const col = node.loc?.start?.column || 0;
    return `${node.type}_${line}_${col}`;
  }

  function getNodeLabel(node) {
    switch (node.type) {
      case 'Program':
        return 'Module';
      case 'FunctionDeclaration':
        return `function ${node.id?.name || 'anonymous'}(${getParams(node.params)})`;
      case 'FunctionExpression':
        return `function ${node.id?.name || ''}(${getParams(node.params)})`;
      case 'ArrowFunctionExpression':
        return `(${getParams(node.params)}) => {...}`;
      case 'ClassDeclaration':
        return `class ${node.id?.name || 'anonymous'}`;
      case 'ClassMethod':
        return `${node.kind === 'constructor' ? 'constructor' : node.key?.name || 'method'}()`;
      case 'ForStatement':
        return 'for loop';
      case 'ForInStatement':
        return `for (${node.left?.declarations?.[0]?.id?.name || '...'} in ...)`;
      case 'ForOfStatement':
        return `for (${node.left?.declarations?.[0]?.id?.name || '...'} of ...)`;
      case 'WhileStatement':
        return 'while loop';
      case 'DoWhileStatement':
        return 'do...while loop';
      case 'IfStatement':
        return 'if';
      case 'SwitchStatement':
        return 'switch';
      case 'TryStatement':
        return 'try';
      case 'CatchClause':
        return `catch (${node.param?.name || 'error'})`;
      case 'CallExpression':
        return getCallLabel(node);
      case 'VariableDeclaration':
        return getVarDeclLabel(node);
      case 'AssignmentExpression':
        return getAssignmentLabel(node);
      case 'ReturnStatement':
        return 'return';
      case 'ThrowStatement':
        return 'throw';
      default:
        return node.type;
    }
  }

  function getParams(params) {
    if (!params || params.length === 0) return '';
    return params
      .map((p) => {
        if (p.type === 'Identifier') return p.name;
        if (p.type === 'AssignmentPattern') return `${p.left?.name || '...'}=...`;
        if (p.type === 'RestElement') return `...${p.argument?.name || 'args'}`;
        if (p.type === 'ObjectPattern') return '{...}';
        if (p.type === 'ArrayPattern') return '[...]';
        return '...';
      })
      .join(', ');
  }

  function getCallLabel(node) {
    const callee = node.callee;
    if (callee.type === 'Identifier') {
      return `${callee.name}()`;
    } else if (callee.type === 'MemberExpression') {
      const obj = callee.object?.name || '...';
      const prop = callee.property?.name || '...';
      return `${obj}.${prop}()`;
    }
    return 'call()';
  }

  function getVarDeclLabel(node) {
    const kind = node.kind; // let, const, var
    const names = node.declarations
      .map((d) => {
        if (d.id.type === 'Identifier') return d.id.name;
        if (d.id.type === 'ObjectPattern') return '{...}';
        if (d.id.type === 'ArrayPattern') return '[...]';
        return '...';
      })
      .join(', ');
    return `${kind} ${names}`;
  }

  function getAssignmentLabel(node) {
    const left = node.left;
    if (left.type === 'Identifier') {
      return `${left.name} ${node.operator} ...`;
    } else if (left.type === 'MemberExpression') {
      const obj = left.object?.name || '...';
      const prop = left.property?.name || left.property?.value || '...';
      return `${obj}[${prop}] ${node.operator} ...`;
    }
    return `... ${node.operator} ...`;
  }

  function visit(node, parentId = null) {
    if (!node || typeof node !== 'object') return;

    // Handle arrays
    if (Array.isArray(node)) {
      node.forEach((child) => visit(child, parentId));
      return;
    }

    // Skip non-AST objects
    if (!node.type) return;

    const isImportant = importantTypes.has(node.type);
    let currentParentId = parentId;

    if (isImportant) {
      const nodeId = getNodeId(node);
      nodes.push({
        id: nodeId,
        type: node.type,
        label: getNodeLabel(node),
        line: node.loc?.start?.line || null,
        column: node.loc?.start?.column || null,
        start_offset: node.start || null,
        end_offset: node.end || null,
      });

      if (parentId) {
        edges.push({
          source: parentId,
          target: nodeId,
          type: 'contains',
        });
      }

      currentParentId = nodeId;
    }

    // Traverse child nodes
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
      const child = node[key];
      if (child && typeof child === 'object') {
        visit(child, currentParentId);
      }
    }
  }

  visit(ast.program || ast);

  return { nodes, edges };
}

/**
 * Build call graph from Babel AST.
 * @param {object} ast - Babel AST
 * @returns {object} Call graph with nodes and edges
 */
function buildCallGraph(ast) {
  const functions = new Map(); // name -> { id, line, type }
  const calls = []; // { caller, callee, line, isRecursive }

  // First pass: collect all function declarations
  function collectFunctions(node, currentScope = null) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((child) => collectFunctions(child, currentScope));
      return;
    }
    if (!node.type) return;

    let funcName = null;
    let funcType = 'function';

    switch (node.type) {
      case 'FunctionDeclaration':
        funcName = node.id?.name;
        break;
      case 'VariableDeclarator':
        if (
          node.init?.type === 'FunctionExpression' ||
          node.init?.type === 'ArrowFunctionExpression'
        ) {
          funcName = node.id?.name;
          funcType = node.init.type === 'ArrowFunctionExpression' ? 'arrow' : 'function';
        }
        break;
      case 'ClassMethod':
        funcName = node.key?.name;
        funcType = 'method';
        break;
    }

    if (funcName) {
      functions.set(funcName, {
        id: funcName,
        line: node.loc?.start?.line || null,
        type: funcType,
      });
    }

    // Continue traversal
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
      const child = node[key];
      if (child && typeof child === 'object') {
        collectFunctions(child, funcName || currentScope);
      }
    }
  }

  // Second pass: collect all function calls within functions
  function collectCalls(node, currentFunction = null) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((child) => collectCalls(child, currentFunction));
      return;
    }
    if (!node.type) return;

    // Track current function context
    let newContext = currentFunction;
    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      if (node.type === 'FunctionDeclaration' && node.id?.name) {
        newContext = node.id.name;
      }
    }

    // Handle VariableDeclarator with function assignment
    if (node.type === 'VariableDeclarator') {
      if (
        node.init?.type === 'FunctionExpression' ||
        node.init?.type === 'ArrowFunctionExpression'
      ) {
        const funcName = node.id?.name;
        if (funcName) {
          collectCalls(node.init, funcName);
          return;
        }
      }
    }

    // Collect call expressions
    if (node.type === 'CallExpression' && currentFunction) {
      let calleeName = null;
      if (node.callee.type === 'Identifier') {
        calleeName = node.callee.name;
      } else if (node.callee.type === 'MemberExpression') {
        calleeName = node.callee.property?.name;
      }

      if (calleeName && functions.has(calleeName)) {
        calls.push({
          source: currentFunction,
          target: calleeName,
          line: node.loc?.start?.line || null,
          isRecursive: currentFunction === calleeName,
        });
      }
    }

    // Continue traversal
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
      const child = node[key];
      if (child && typeof child === 'object') {
        collectCalls(child, newContext);
      }
    }
  }

  const program = ast.program || ast;
  collectFunctions(program);
  collectCalls(program);

  // Add __main__ node for module-level calls
  const moduleLevelCalls = [];
  function findModuleCalls(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(findModuleCalls);
      return;
    }
    if (!node.type) return;

    // Skip function bodies
    if (
      node.type === 'FunctionDeclaration' ||
      node.type === 'FunctionExpression' ||
      node.type === 'ArrowFunctionExpression'
    ) {
      return;
    }

    if (node.type === 'CallExpression') {
      let calleeName = null;
      if (node.callee.type === 'Identifier') {
        calleeName = node.callee.name;
      }
      if (calleeName && functions.has(calleeName)) {
        moduleLevelCalls.push({
          source: '__main__',
          target: calleeName,
          line: node.loc?.start?.line || null,
          isRecursive: false,
        });
      }
    }

    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
      if (
        key === 'init' &&
        node[key] &&
        (node[key].type === 'FunctionExpression' || node[key].type === 'ArrowFunctionExpression')
      ) {
        continue; // Skip function definitions in variable declarations
      }
      const child = node[key];
      if (child && typeof child === 'object') {
        findModuleCalls(child);
      }
    }
  }

  findModuleCalls(program.body || program);

  // Build final graph
  const graphNodes = Array.from(functions.values());
  if (moduleLevelCalls.length > 0) {
    graphNodes.unshift({ id: '__main__', line: 1, type: 'module' });
  }

  const graphEdges = [...calls, ...moduleLevelCalls];

  return { nodes: graphNodes, edges: graphEdges };
}

/**
 * Analyze complexity of JavaScript code.
 * @param {object} ast - Babel AST
 * @returns {object} Complexity analysis result
 */
function analyzeComplexity(ast) {
  let maxLoopDepth = 0;
  let currentLoopDepth = 0;
  let hasRecursion = false;
  let hasHalvingPattern = false;
  const functionCalls = new Map(); // funcName -> Set of called functions

  function visit(node, currentFunction = null) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((child) => visit(child, currentFunction));
      return;
    }
    if (!node.type) return;

    // Track function context
    let newContext = currentFunction;
    if (node.type === 'FunctionDeclaration' && node.id?.name) {
      newContext = node.id.name;
      functionCalls.set(newContext, new Set());
    }

    // Check for loops
    if (
      node.type === 'ForStatement' ||
      node.type === 'ForInStatement' ||
      node.type === 'ForOfStatement' ||
      node.type === 'WhileStatement' ||
      node.type === 'DoWhileStatement'
    ) {
      currentLoopDepth++;
      maxLoopDepth = Math.max(maxLoopDepth, currentLoopDepth);

      // Check for halving pattern in loop
      if (node.type === 'WhileStatement' || node.type === 'ForStatement') {
        checkHalvingPattern(node);
      }

      // Visit children
      for (const key of Object.keys(node)) {
        if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
        const child = node[key];
        if (child && typeof child === 'object') {
          visit(child, newContext);
        }
      }

      currentLoopDepth--;
      return;
    }

    // Check for array methods that iterate
    if (node.type === 'CallExpression' && node.callee?.type === 'MemberExpression') {
      const methodName = node.callee.property?.name;
      if (['map', 'filter', 'reduce', 'forEach', 'find', 'some', 'every'].includes(methodName)) {
        currentLoopDepth++;
        maxLoopDepth = Math.max(maxLoopDepth, currentLoopDepth);
        // Visit the callback
        if (node.arguments?.[0]) {
          visit(node.arguments[0], newContext);
        }
        currentLoopDepth--;
        return;
      }
    }

    // Check for recursive calls
    if (node.type === 'CallExpression' && newContext) {
      const calleeName = node.callee?.name;
      if (calleeName) {
        if (calleeName === newContext) {
          hasRecursion = true;
        }
        if (functionCalls.has(newContext)) {
          functionCalls.get(newContext).add(calleeName);
        }
      }
    }

    // Continue traversal
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
      const child = node[key];
      if (child && typeof child === 'object') {
        visit(child, newContext);
      }
    }
  }

  function checkHalvingPattern(node) {
    // Check update expression for halving patterns
    const update = node.update || node.body;
    if (!update) return;

    function checkNode(n) {
      if (!n || typeof n !== 'object') return;

      // x = x / 2, x /= 2
      if (n.type === 'AssignmentExpression') {
        if (n.operator === '/=' || n.operator === '>>=' || n.operator === '>>>=') {
          hasHalvingPattern = true;
          return;
        }
        if (n.operator === '=' && n.right?.type === 'BinaryExpression') {
          if (n.right.operator === '/' || n.right.operator === '>>' || n.right.operator === '>>>') {
            if (n.right.right?.value === 2 || n.right.right?.value === 1) {
              hasHalvingPattern = true;
              return;
            }
          }
        }
      }

      // Math.floor(x / 2)
      if (n.type === 'CallExpression') {
        if (
          n.callee?.object?.name === 'Math' &&
          n.callee?.property?.name === 'floor' &&
          n.arguments?.[0]?.type === 'BinaryExpression' &&
          n.arguments[0].operator === '/'
        ) {
          hasHalvingPattern = true;
          return;
        }
      }

      for (const key of Object.keys(n)) {
        if (key === 'loc' || key === 'start' || key === 'end' || key === 'type') continue;
        const child = n[key];
        if (child && typeof child === 'object') {
          checkNode(child);
        }
      }
    }

    checkNode(node);
  }

  const program = ast.program || ast;
  visit(program);

  // Determine complexity
  let complexity, reasoning, confidence;
  const assumptions = [];

  if (hasHalvingPattern) {
    complexity = 'O(log n)';
    reasoning = 'Binary search or halving pattern detected';
    confidence = 'high';
    assumptions.push('Input size is halved in each iteration');
  } else if (hasRecursion && maxLoopDepth === 0) {
    complexity = 'O(2^n)';
    reasoning = 'Recursive function without memoization';
    confidence = 'medium';
    assumptions.push('Recursive branching without caching');
  } else if (maxLoopDepth === 0) {
    complexity = 'O(1)';
    reasoning = 'No loops or iteration detected';
    confidence = 'high';
  } else if (maxLoopDepth === 1) {
    complexity = 'O(n)';
    reasoning = 'Single loop or iteration';
    confidence = 'high';
    assumptions.push('Loop iterates proportionally to input size');
  } else if (maxLoopDepth === 2) {
    complexity = 'O(n²)';
    reasoning = 'Nested loops (depth 2)';
    confidence = 'high';
    assumptions.push('Both loops iterate over similar-sized input');
  } else {
    complexity = `O(n^${maxLoopDepth})`;
    reasoning = `Nested loops (depth ${maxLoopDepth})`;
    confidence = 'medium';
    assumptions.push('All loops iterate over similar-sized input');
  }

  return { complexity, reasoning, confidence, assumptions };
}

module.exports = { parse, astToGraph, buildCallGraph, analyzeComplexity };
