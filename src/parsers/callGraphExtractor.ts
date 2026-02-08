import type { TreeSitterNode, TreeSitterTree } from './treeSitter';
import type { CallNode, CallEdge, CallGraph } from '../types';
import type { Language } from './languageConfig';
import { FUNCTION_TYPES, CALL_TYPES } from './languageConfig';

interface FunctionInfo {
  name: string;
  line: number;
  type: string;
  node: TreeSitterNode;
}

interface CallInfo {
  callee: string;
  line: number;
  enclosingFunction: string | null;
}

export function extractCallGraph(tree: TreeSitterTree, language: Language): CallGraph {
  const functionTypes = FUNCTION_TYPES[language];
  const callTypes = CALL_TYPES[language];

  const functions = new Map<string, FunctionInfo>();
  const calls: CallInfo[] = [];
  let currentFunction: string | null = null;

  function extractFunctionName(node: TreeSitterNode): string | null {
    // Try to find the name child node
    const nameNode = node.childForFieldName('name');
    if (nameNode) {
      return nameNode.text;
    }

    // Fallback: look for identifier child
    for (const child of node.namedChildren) {
      if (child.type === 'identifier' || child.type === 'property_identifier') {
        return child.text;
      }
    }

    // For anonymous functions, generate a name
    return `anonymous_${node.startPosition.row + 1}`;
  }

  function extractCalleeName(node: TreeSitterNode): string | null {
    // For call expressions, the function being called is usually the first child
    const funcNode = node.childForFieldName('function');
    if (funcNode) {
      // Handle method calls like obj.method() - get just the method name
      if (funcNode.type === 'member_expression' || funcNode.type === 'attribute') {
        const property = funcNode.childForFieldName('property') || funcNode.childForFieldName('attribute');
        if (property) {
          return property.text;
        }
      }
      // Simple function call
      if (funcNode.type === 'identifier') {
        return funcNode.text;
      }
      // Return the full text for complex expressions
      return funcNode.text.split('\n')[0].slice(0, 30);
    }

    // For Python calls, look for the function child directly
    for (const child of node.namedChildren) {
      if (child.type === 'identifier') {
        return child.text;
      }
      if (child.type === 'attribute') {
        const attr = child.childForFieldName('attribute');
        return attr ? attr.text : child.text;
      }
    }

    // Java method_invocation uses 'name' field
    const nameNode = node.childForFieldName('name');
    if (nameNode) {
      return nameNode.text;
    }

    return null;
  }

  function visit(node: TreeSitterNode): void {
    const prevFunction = currentFunction;

    // Check if this is a function definition
    if (functionTypes.has(node.type)) {
      const name = extractFunctionName(node);
      if (name) {
        functions.set(name, {
          name,
          line: node.startPosition.row + 1,
          type: node.type,
          node,
        });
        currentFunction = name;
      }
    }

    // Check if this is a call
    if (callTypes.has(node.type)) {
      const callee = extractCalleeName(node);
      if (callee) {
        calls.push({
          callee,
          line: node.startPosition.row + 1,
          enclosingFunction: currentFunction,
        });
      }
    }

    // Recurse into children
    for (const child of node.namedChildren) {
      visit(child);
    }

    // Restore previous function context
    if (functionTypes.has(node.type)) {
      currentFunction = prevFunction;
    }
  }

  visit(tree.rootNode);

  // Build call graph nodes and edges
  const nodes: CallNode[] = Array.from(functions.values()).map(f => ({
    id: f.name,
    type: f.type,
    line: f.line,
  }));

  // Add a node for module-level code if there are module-level calls
  const moduleLevelCalls = calls.filter(c => c.enclosingFunction === null);
  if (moduleLevelCalls.length > 0) {
    nodes.push({
      id: '<module>',
      type: 'module',
      line: 1,
    });
  }

  // Build edges (only for calls to defined functions)
  const definedFunctions = new Set(functions.keys());
  const edges: CallEdge[] = [];
  const edgeSet = new Set<string>();

  for (const call of calls) {
    // Only create edge if callee is a defined function
    if (definedFunctions.has(call.callee)) {
      const source = call.enclosingFunction ?? '<module>';
      const target = call.callee;
      const edgeKey = `${source}->${target}`;

      // Avoid duplicate edges
      if (!edgeSet.has(edgeKey)) {
        edgeSet.add(edgeKey);
        edges.push({
          source,
          target,
          line: call.line,
          isRecursive: source === target,
        });
      }
    }
  }

  return { nodes, edges };
}
