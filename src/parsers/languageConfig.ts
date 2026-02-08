export type Language = 'python' | 'javascript' | 'typescript' | 'go' | 'rust' | 'java' | 'cpp';

export const SUPPORTED_LANGUAGES: Language[] = [
  'python',
  'javascript',
  'typescript',
  'go',
  'rust',
  'java',
  'cpp',
];

export const LANGUAGE_LABELS: Record<Language, string> = {
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  go: 'Go',
  rust: 'Rust',
  java: 'Java',
  cpp: 'C++',
};

// Languages that support runtime execution (backend required)
export const EXECUTABLE_LANGUAGES: Set<Language> = new Set(['python', 'javascript', 'typescript', 'go', 'cpp', 'java', 'rust']);

// Important node types for AST visualization (filtered to reduce noise)
export const IMPORTANT_TYPES: Record<Language, Set<string>> = {
  python: new Set([
    'module',
    'function_definition',
    'class_definition',
    'for_statement',
    'while_statement',
    'if_statement',
    'elif_clause',
    'else_clause',
    'try_statement',
    'except_clause',
    'with_statement',
    'call',
    'assignment',
    'return_statement',
    'import_statement',
    'import_from_statement',
    'decorated_definition',
    'lambda',
    'list_comprehension',
    'dictionary_comprehension',
    'generator_expression',
  ]),
  javascript: new Set([
    'program',
    'function_declaration',
    'function_expression',
    'arrow_function',
    'class_declaration',
    'method_definition',
    'for_statement',
    'for_in_statement',
    'for_of_statement',
    'while_statement',
    'do_statement',
    'if_statement',
    'else_clause',
    'try_statement',
    'catch_clause',
    'switch_statement',
    'case_clause',
    'call_expression',
    'variable_declaration',
    'assignment_expression',
    'return_statement',
    'import_statement',
    'export_statement',
  ]),
  typescript: new Set([
    'program',
    'function_declaration',
    'function_expression',
    'arrow_function',
    'class_declaration',
    'method_definition',
    'for_statement',
    'for_in_statement',
    'for_of_statement',
    'while_statement',
    'do_statement',
    'if_statement',
    'else_clause',
    'try_statement',
    'catch_clause',
    'switch_statement',
    'case_clause',
    'call_expression',
    'variable_declaration',
    'lexical_declaration',
    'assignment_expression',
    'return_statement',
    'import_statement',
    'export_statement',
    'interface_declaration',
    'type_alias_declaration',
  ]),
  go: new Set([
    'source_file',
    'function_declaration',
    'method_declaration',
    'type_declaration',
    'for_statement',
    'range_clause',
    'if_statement',
    'else_clause',
    'switch_statement',
    'select_statement',
    'case_clause',
    'defer_statement',
    'go_statement',
    'call_expression',
    'var_declaration',
    'short_var_declaration',
    'assignment_statement',
    'return_statement',
    'import_declaration',
  ]),
  rust: new Set([
    'source_file',
    'function_item',
    'impl_item',
    'struct_item',
    'enum_item',
    'trait_item',
    'for_expression',
    'while_expression',
    'loop_expression',
    'if_expression',
    'else_clause',
    'match_expression',
    'match_arm',
    'call_expression',
    'let_declaration',
    'assignment_expression',
    'return_expression',
    'use_declaration',
    'macro_invocation',
  ]),
  java: new Set([
    'program',
    'class_declaration',
    'interface_declaration',
    'method_declaration',
    'constructor_declaration',
    'for_statement',
    'enhanced_for_statement',
    'while_statement',
    'do_statement',
    'if_statement',
    'else_clause',
    'try_statement',
    'catch_clause',
    'switch_statement',
    'switch_block_statement_group',
    'method_invocation',
    'local_variable_declaration',
    'assignment_expression',
    'return_statement',
    'import_declaration',
    'throw_statement',
  ]),
  cpp: new Set([
    'translation_unit',
    'function_definition',
    'class_specifier',
    'struct_specifier',
    'for_statement',
    'for_range_loop',
    'while_statement',
    'do_statement',
    'if_statement',
    'else_clause',
    'try_statement',
    'catch_clause',
    'switch_statement',
    'case_statement',
    'call_expression',
    'declaration',
    'assignment_expression',
    'return_statement',
    'preproc_include',
    'using_declaration',
    'namespace_definition',
    'template_declaration',
  ]),
};

// Node types that represent function definitions
export const FUNCTION_TYPES: Record<Language, Set<string>> = {
  python: new Set(['function_definition']),
  javascript: new Set(['function_declaration', 'function_expression', 'arrow_function', 'method_definition']),
  typescript: new Set(['function_declaration', 'function_expression', 'arrow_function', 'method_definition']),
  go: new Set(['function_declaration', 'method_declaration']),
  rust: new Set(['function_item']),
  java: new Set(['method_declaration', 'constructor_declaration']),
  cpp: new Set(['function_definition']),
};

// Node types that represent function/method calls
export const CALL_TYPES: Record<Language, Set<string>> = {
  python: new Set(['call']),
  javascript: new Set(['call_expression']),
  typescript: new Set(['call_expression']),
  go: new Set(['call_expression']),
  rust: new Set(['call_expression', 'macro_invocation']),
  java: new Set(['method_invocation']),
  cpp: new Set(['call_expression']),
};

// Node types that represent loops (for complexity analysis)
export const LOOP_TYPES: Record<Language, Set<string>> = {
  python: new Set(['for_statement', 'while_statement', 'list_comprehension', 'dictionary_comprehension', 'generator_expression']),
  javascript: new Set(['for_statement', 'for_in_statement', 'for_of_statement', 'while_statement', 'do_statement']),
  typescript: new Set(['for_statement', 'for_in_statement', 'for_of_statement', 'while_statement', 'do_statement']),
  go: new Set(['for_statement']),
  rust: new Set(['for_expression', 'while_expression', 'loop_expression']),
  java: new Set(['for_statement', 'enhanced_for_statement', 'while_statement', 'do_statement']),
  cpp: new Set(['for_statement', 'for_range_loop', 'while_statement', 'do_statement']),
};

// Field names for extracting function names
export const FUNCTION_NAME_FIELD: Record<Language, string> = {
  python: 'name',
  javascript: 'name',
  typescript: 'name',
  go: 'name',
  rust: 'name',
  java: 'name',
  cpp: 'declarator',
};

// Field names for extracting call targets (function being called)
export const CALL_TARGET_FIELD: Record<Language, string> = {
  python: 'function',
  javascript: 'function',
  typescript: 'function',
  go: 'function',
  rust: 'function',
  java: 'name', // method name in Java
  cpp: 'function',
};

// Get a human-readable label for an AST node
export function getNodeLabel(nodeType: string, nodeText: string, language: Language): string {
  const funcTypes = FUNCTION_TYPES[language];
  const callTypes = CALL_TYPES[language];
  const loopTypes = LOOP_TYPES[language];

  if (funcTypes.has(nodeType)) {
    return `fn: ${extractName(nodeText)}`;
  }
  if (callTypes.has(nodeType)) {
    return `call: ${extractName(nodeText)}`;
  }
  if (loopTypes.has(nodeType)) {
    return nodeType.replace(/_/g, ' ');
  }
  if (nodeType.includes('class') || nodeType.includes('struct') || nodeType.includes('interface')) {
    return `class: ${extractName(nodeText)}`;
  }
  if (nodeType.includes('if') || nodeType.includes('elif')) {
    return 'if';
  }
  if (nodeType.includes('else')) {
    return 'else';
  }
  if (nodeType.includes('return')) {
    return 'return';
  }
  if (nodeType.includes('import') || nodeType.includes('use')) {
    return 'import';
  }

  return nodeType.replace(/_/g, ' ');
}

// Extract a name from a node's text (first identifier-like part)
function extractName(text: string): string {
  // Get the first word/identifier from the text
  const match = text.match(/^[\w]+(?:\s+[\w]+)?/);
  if (match) {
    const parts = match[0].split(/\s+/);
    // Return last part (usually the actual name, after keywords)
    return parts[parts.length - 1].slice(0, 20);
  }
  return text.slice(0, 15);
}
