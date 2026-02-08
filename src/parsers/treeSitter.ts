import type { Language } from './languageConfig';

// Declare global TreeSitter from CDN script
declare global {
  interface Window {
    TreeSitter: any;
  }
}

// web-tree-sitter types
export interface TreeSitterNode {
  type: string;
  text: string;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
  startIndex: number;
  endIndex: number;
  namedChildren: TreeSitterNode[];
  childForFieldName(fieldName: string): TreeSitterNode | null;
}

export interface TreeSitterTree {
  rootNode: TreeSitterNode;
}

const GRAMMAR_PATHS: Record<Language, string> = {
  python: '/grammars/tree-sitter-python.wasm',
  javascript: '/grammars/tree-sitter-javascript.wasm',
  typescript: '/grammars/tree-sitter-typescript.wasm',
  go: '/grammars/tree-sitter-go.wasm',
  rust: '/grammars/tree-sitter-rust.wasm',
  java: '/grammars/tree-sitter-java.wasm',
  cpp: '/grammars/tree-sitter-cpp.wasm',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Parser: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let parser: any = null;
let initPromise: Promise<void> | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const loadedLanguages = new Map<Language, any>();

export async function initTreeSitter(): Promise<void> {
  if (parser) return;

  if (initPromise) {
    await initPromise;
    return;
  }

  initPromise = (async () => {
    // Use global TreeSitter loaded via script tag in index.html
    Parser = window.TreeSitter;

    if (!Parser) {
      throw new Error('TreeSitter not found. Ensure the script is loaded in index.html.');
    }

    await Parser.init({
      locateFile: (scriptName: string) =>
        scriptName === 'tree-sitter.wasm' ? '/grammars/tree-sitter.wasm' : scriptName,
    });

    parser = new Parser();
  })();

  await initPromise;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadLanguage(language: Language): Promise<any> {
  await initTreeSitter();

  const cached = loadedLanguages.get(language);
  if (cached) return cached;

  const path = GRAMMAR_PATHS[language];
  if (!path) {
    throw new Error(`Unsupported language: ${language}`);
  }

  const lang = await Parser.Language.load(path);
  loadedLanguages.set(language, lang);
  return lang;
}

export async function parse(code: string, language: Language): Promise<TreeSitterTree> {
  await initTreeSitter();

  const lang = await loadLanguage(language);
  parser.setLanguage(lang);

  return parser.parse(code) as TreeSitterTree;
}

export function isLanguageLoaded(language: Language): boolean {
  return loadedLanguages.has(language);
}

export function getLoadedLanguages(): Language[] {
  return Array.from(loadedLanguages.keys());
}
