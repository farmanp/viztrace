import type { TreeSitterNode, TreeSitterTree } from './treeSitter';
import type { Complexity } from '../types';
import type { Language } from './languageConfig';
import { LOOP_TYPES, FUNCTION_TYPES, CALL_TYPES } from './languageConfig';

interface AnalysisResult {
  maxLoopDepth: number;
  hasRecursion: boolean;
  recursiveFunctions: string[];
  loopPatterns: string[];
  functionComplexities: Map<string, number>;
}

export function analyzeComplexity(tree: TreeSitterTree, language: Language): Complexity {
  const result = analyzeTree(tree, language);
  return computeComplexity(result);
}

function analyzeTree(tree: TreeSitterTree, language: Language): AnalysisResult {
  const loopTypes = LOOP_TYPES[language];
  const functionTypes = FUNCTION_TYPES[language];
  const callTypes = CALL_TYPES[language];

  let maxLoopDepth = 0;
  const recursiveFunctions: string[] = [];
  const loopPatterns: string[] = [];
  const functionComplexities = new Map<string, number>();

  const definedFunctions = new Set<string>();
  let currentFunction: string | null = null;
  const callsInCurrentFunction = new Set<string>();

  function extractFunctionName(node: TreeSitterNode): string | null {
    const nameNode = node.childForFieldName('name');
    if (nameNode) return nameNode.text;
    for (const child of node.namedChildren) {
      if (child.type === 'identifier') return child.text;
    }
    return null;
  }

  function extractCalleeName(node: TreeSitterNode): string | null {
    const funcNode = node.childForFieldName('function');
    if (funcNode) {
      if (funcNode.type === 'identifier') return funcNode.text;
      if (funcNode.type === 'member_expression' || funcNode.type === 'attribute') {
        const property = funcNode.childForFieldName('property') || funcNode.childForFieldName('attribute');
        if (property) return property.text;
      }
    }
    for (const child of node.namedChildren) {
      if (child.type === 'identifier') return child.text;
    }
    const nameNode = node.childForFieldName('name');
    if (nameNode) return nameNode.text;
    return null;
  }

  // First pass: collect function definitions
  function collectFunctions(node: TreeSitterNode): void {
    if (functionTypes.has(node.type)) {
      const name = extractFunctionName(node);
      if (name) definedFunctions.add(name);
    }
    for (const child of node.namedChildren) {
      collectFunctions(child);
    }
  }

  collectFunctions(tree.rootNode);

  // Second pass: analyze loops and recursion
  function visit(node: TreeSitterNode, loopDepth: number): void {
    const prevFunction = currentFunction;

    if (functionTypes.has(node.type)) {
      currentFunction = extractFunctionName(node);
      callsInCurrentFunction.clear();
    }

    if (loopTypes.has(node.type)) {
      const newDepth = loopDepth + 1;
      maxLoopDepth = Math.max(maxLoopDepth, newDepth);

      // Track loop pattern
      if (newDepth === 1) {
        loopPatterns.push('single loop');
      } else if (newDepth === 2) {
        loopPatterns.push('nested loop');
      } else if (newDepth >= 3) {
        loopPatterns.push('deeply nested loop');
      }

      // Visit children with incremented depth
      for (const child of node.namedChildren) {
        visit(child, newDepth);
      }
    } else if (callTypes.has(node.type)) {
      const callee = extractCalleeName(node);
      if (callee) {
        callsInCurrentFunction.add(callee);

        // Check for recursion
        if (currentFunction && callee === currentFunction) {
          if (!recursiveFunctions.includes(currentFunction)) {
            recursiveFunctions.push(currentFunction);
          }
        }
      }

      for (const child of node.namedChildren) {
        visit(child, loopDepth);
      }
    } else {
      for (const child of node.namedChildren) {
        visit(child, loopDepth);
      }
    }

    // When exiting a function, record its loop depth
    if (functionTypes.has(node.type) && currentFunction) {
      functionComplexities.set(currentFunction, maxLoopDepth);
      currentFunction = prevFunction;
    }
  }

  visit(tree.rootNode, 0);

  return {
    maxLoopDepth,
    hasRecursion: recursiveFunctions.length > 0,
    recursiveFunctions,
    loopPatterns: [...new Set(loopPatterns)],
    functionComplexities,
  };
}

function computeComplexity(result: AnalysisResult): Complexity {
  const { maxLoopDepth, hasRecursion, recursiveFunctions, loopPatterns } = result;

  let complexity: string;
  let confidence: string;
  const assumptions: string[] = [];
  let reasoning: string;

  // Determine complexity based on analysis
  if (maxLoopDepth === 0 && !hasRecursion) {
    complexity = 'O(1)';
    confidence = 'high';
    reasoning = 'No loops or recursion detected. Constant time operations only.';
  } else if (hasRecursion) {
    // Recursion makes complexity harder to determine
    if (maxLoopDepth === 0) {
      complexity = 'O(2^n)';
      confidence = 'low';
      reasoning = `Recursive function(s) detected: ${recursiveFunctions.join(', ')}. Assuming exponential without memoization.`;
      assumptions.push('Assumes no memoization or caching');
      assumptions.push('Recursion depth depends on input size');
    } else {
      complexity = 'O(n * 2^n)';
      confidence = 'low';
      reasoning = `Recursion with ${maxLoopDepth} level(s) of nesting. Complex interaction between loops and recursion.`;
      assumptions.push('Loop iterations scale with input');
      assumptions.push('Recursion is exponential');
    }
  } else {
    // Pure loop-based complexity
    switch (maxLoopDepth) {
      case 1:
        complexity = 'O(n)';
        confidence = 'medium';
        reasoning = 'Single level of iteration detected.';
        assumptions.push('Loop iterates proportional to input size');
        break;
      case 2:
        complexity = 'O(n²)';
        confidence = 'medium';
        reasoning = 'Nested loops detected (2 levels deep).';
        assumptions.push('Both loops iterate proportional to input size');
        break;
      case 3:
        complexity = 'O(n³)';
        confidence = 'medium';
        reasoning = 'Deeply nested loops detected (3 levels deep).';
        assumptions.push('All loops iterate proportional to input size');
        break;
      default:
        complexity = `O(n^${maxLoopDepth})`;
        confidence = 'low';
        reasoning = `Very deeply nested loops detected (${maxLoopDepth} levels deep).`;
        assumptions.push('All loops iterate proportional to input size');
        assumptions.push('This pattern is unusual and may indicate a problem');
    }
  }

  // Add loop pattern info to reasoning
  if (loopPatterns.length > 0) {
    reasoning += ` Patterns found: ${loopPatterns.join(', ')}.`;
  }

  return {
    complexity,
    confidence,
    assumptions,
    reasoning,
  };
}
