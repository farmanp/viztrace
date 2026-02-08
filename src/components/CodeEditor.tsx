import { useRef, useEffect, MutableRefObject } from 'react';
import Editor, { OnMount, BeforeMount } from '@monaco-editor/react';
import type { editor } from 'monaco-editor';
import type { Language } from '../types';

interface EditorRefHandle {
  setScrollTop: (scrollTop: number) => void;
}

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  activeLine: number | null; // Line to highlight (1-indexed)
  readOnly?: boolean;
  editorRef?: MutableRefObject<EditorRefHandle | null>;
  onScroll?: (scrollTop: number) => void;
  language?: Language;
}

function CodeEditor({
  value,
  onChange,
  activeLine,
  readOnly = false,
  editorRef: externalEditorRef,
  onScroll,
  language = 'python',
}: CodeEditorProps) {
  const internalEditorRef = useRef<editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<editor.IEditorDecorationsCollection | null>(null);

  const handleBeforeMount: BeforeMount = (monaco) => {
    // Define custom theme based on vs-dark
    monaco.editor.defineTheme('custom-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '6A9955' },
        { token: 'keyword', foreground: 'C586C0' },
        { token: 'string', foreground: 'CE9178' },
        { token: 'number', foreground: 'B5CEA8' },
        { token: 'type', foreground: '4EC9B0' },
      ],
      colors: {
        'editor.background': '#0d0d0d',
        'editor.foreground': '#D4D4D4',
        'editor.lineHighlightBackground': '#1a1a1a',
        'editor.selectionBackground': '#264F78',
        'editorCursor.foreground': '#AEAFAD',
        'editorLineNumber.foreground': '#858585',
        'editorLineNumber.activeForeground': '#C6C6C6',
        'editor.inactiveSelectionBackground': '#3A3D41',
        'editorGutter.background': '#0d0d0d',
      },
    });
  };

  const handleEditorMount: OnMount = (editor) => {
    internalEditorRef.current = editor;
    // Initialize decorations collection
    decorationsRef.current = editor.createDecorationsCollection([]);

    // Expose editor methods via external ref
    if (externalEditorRef) {
      externalEditorRef.current = {
        setScrollTop: (scrollTop: number) => {
          editor.setScrollTop(scrollTop);
        },
      };
    }

    // Set up scroll listener
    if (onScroll) {
      editor.onDidScrollChange((e) => {
        if (e.scrollTopChanged) {
          onScroll(e.scrollTop);
        }
      });
    }
  };

  const handleChange = (newValue: string | undefined) => {
    if (newValue !== undefined) {
      onChange(newValue);
    }
  };

  // Update decorations when activeLine changes
  useEffect(() => {
    if (!internalEditorRef.current || !decorationsRef.current) return;

    if (activeLine !== null && activeLine > 0) {
      // Set decoration for the active line
      decorationsRef.current.set([
        {
          range: {
            startLineNumber: activeLine,
            startColumn: 1,
            endLineNumber: activeLine,
            endColumn: 1,
          },
          options: {
            isWholeLine: true,
            className: 'active-line-decoration',
            glyphMarginClassName: 'active-line-glyph',
            inlineClassName: undefined,
            linesDecorationsClassName: 'active-line-indicator',
          },
        },
      ]);

      // Reveal the active line in the editor viewport
      internalEditorRef.current.revealLineInCenterIfOutsideViewport(activeLine);
    } else {
      // Clear decorations when no active line
      decorationsRef.current.clear();
    }
  }, [activeLine]);

  return (
    <>
      <style>{`
        .active-line-decoration {
          background-color: rgba(59, 130, 246, 0.2) !important;
        }
        .active-line-glyph {
          background-color: rgb(59, 130, 246);
          border-radius: 50%;
          margin-left: 5px;
          width: 8px !important;
          height: 8px !important;
          margin-top: 6px;
        }
        .active-line-indicator {
          background-color: rgb(59, 130, 246);
          width: 3px !important;
        }
      `}</style>
      <Editor
        height="100%"
        language={language}
        theme="custom-dark"
        value={value}
        onChange={handleChange}
        beforeMount={handleBeforeMount}
        onMount={handleEditorMount}
        options={{
          readOnly,
          minimap: { enabled: false },
          lineNumbers: 'on',
          glyphMargin: true,
          folding: true,
          lineDecorationsWidth: 10,
          lineNumbersMinChars: 3,
          scrollBeyondLastLine: false,
          automaticLayout: true,
          fontSize: 14,
          fontFamily: "'SF Mono', 'Fira Code', 'Cascadia Code', Menlo, Monaco, 'Courier New', monospace",
          fontLigatures: true,
          tabSize: 4,
          insertSpaces: true,
          wordWrap: 'off',
          renderWhitespace: 'selection',
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
          smoothScrolling: true,
          padding: { top: 16, bottom: 16 },
          scrollbar: {
            vertical: 'auto',
            horizontal: 'auto',
            useShadows: false,
            verticalScrollbarSize: 10,
            horizontalScrollbarSize: 10,
          },
        }}
      />
    </>
  );
}

export default CodeEditor;
