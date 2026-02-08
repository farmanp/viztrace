import { useReducer, useEffect, useCallback, useMemo, useState } from 'react';
import CodeEditor from './components/CodeEditor';
import GraphView from './components/GraphView';
import ConsolePanel from './components/ConsolePanel';
import Controls from './components/Controls';
import HashMapView from './components/HashMapView';
import TraceTable from './components/TraceTable';
import ArrayView, { extractIndexVariables } from './components/ArrayView';
import RepoReviewMode from './components/RepoReviewMode';
import { runCode, formatCode, runJsCode, runTsCode, runGoCode, runCppCode, runJavaCode, runRustCode } from './api';
import {
  parse,
  convertToGraph,
  extractCallGraph,
  analyzeComplexity,
  type Language,
  SUPPORTED_LANGUAGES,
  LANGUAGE_LABELS,
  EXECUTABLE_LANGUAGES,
} from './parsers';
import type { AppState, AppAction } from './types';
import './styles.css';

const DEFAULT_CODE: Record<Language, string> = {
  python: `def fibonacci(n):
    """Calculate the nth Fibonacci number."""
    if n <= 1:
        return n
    return fibonacci(n - 1) + fibonacci(n - 2)

def main():
    for i in range(10):
        result = fibonacci(i)
        print(f"fib({i}) = {result}")

main()
`,
  javascript: `function fibonacci(n) {
  // Calculate the nth Fibonacci number
  if (n <= 1) {
    return n;
  }
  return fibonacci(n - 1) + fibonacci(n - 2);
}

function main() {
  for (let i = 0; i < 10; i++) {
    const result = fibonacci(i);
    console.log(\`fib(\${i}) = \${result}\`);
  }
}

main();
`,
  typescript: `function fibonacci(n: number): number {
  // Calculate the nth Fibonacci number
  if (n <= 1) {
    return n;
  }
  return fibonacci(n - 1) + fibonacci(n - 2);
}

function main(): void {
  for (let i = 0; i < 10; i++) {
    const result: number = fibonacci(i);
    console.log(\`fib(\${i}) = \${result}\`);
  }
}

main();
`,
  go: `package main

import "fmt"

func fibonacci(n int) int {
    if n <= 1 {
        return n
    }
    return fibonacci(n-1) + fibonacci(n-2)
}

func main() {
    for i := 0; i < 10; i++ {
        result := fibonacci(i)
        fmt.Printf("fib(%d) = %d\\n", i, result)
    }
}
`,
  rust: `fn fibonacci(n: u32) -> u32 {
    if n <= 1 {
        return n;
    }
    fibonacci(n - 1) + fibonacci(n - 2)
}

fn main() {
    for i in 0..10 {
        let result = fibonacci(i);
        println!("fib({}) = {}", i, result);
    }
}
`,
  java: `public class Main {
    public static int fibonacci(int n) {
        if (n <= 1) {
            return n;
        }
        return fibonacci(n - 1) + fibonacci(n - 2);
    }

    public static void main(String[] args) {
        for (int i = 0; i < 10; i++) {
            int result = fibonacci(i);
            System.out.println("fib(" + i + ") = " + result);
        }
    }
}
`,
  cpp: `#include <iostream>

int fibonacci(int n) {
    if (n <= 1) {
        return n;
    }
    return fibonacci(n - 1) + fibonacci(n - 2);
}

int main() {
    for (int i = 0; i < 10; i++) {
        int result = fibonacci(i);
        std::cout << "fib(" << i << ") = " << result << std::endl;
    }
    return 0;
}
`,
};

const initialState: AppState = {
  source: DEFAULT_CODE.python,
  astNodes: [],
  astEdges: [],
  callNodes: [],
  callEdges: [],
  complexity: null,
  traceEvents: [],
  currentEventIndex: 0,
  isPlaying: false,
  playbackSpeed: 1,
  stdout: '',
  stderr: '',
  graphMode: 'ast',
  activeNodeId: null,
  isAnalyzing: false,
  isRunning: false,
  isFormatting: false,
  error: null,
};

function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'SET_SOURCE':
      return { ...state, source: action.payload, error: null };

    case 'ANALYZE_START':
      return { ...state, isAnalyzing: true, error: null };

    case 'ANALYZE_SUCCESS': {
      const response = action.payload;
      return {
        ...state,
        isAnalyzing: false,
        astNodes: response.ast.nodes,
        astEdges: response.ast.edges,
        callNodes: response.callGraph.nodes,
        callEdges: response.callGraph.edges,
        complexity: response.complexity,
        error: null,
      };
    }

    case 'ANALYZE_ERROR':
      return { ...state, isAnalyzing: false, error: action.payload };

    case 'RUN_START':
      return {
        ...state,
        isRunning: true,
        stdout: '',
        stderr: '',
        traceEvents: [],
        currentEventIndex: 0,
        error: null,
      };

    case 'RUN_SUCCESS': {
      const response = action.payload;
      // Start at the last event to show final state after Analyze
      const lastIndex = response.events.length > 0 ? response.events.length - 1 : 0;
      return {
        ...state,
        isRunning: false,
        stdout: response.stdout,
        stderr: response.stderr,
        traceEvents: response.events,
        currentEventIndex: lastIndex,
        error: response.terminated && response.reason ? `Runtime error: ${response.reason}` : null,
      };
    }

    case 'RUN_ERROR':
      return { ...state, isRunning: false, error: action.payload };

    case 'FORMAT_START':
      return { ...state, isFormatting: true, error: null };

    case 'FORMAT_SUCCESS':
      return { ...state, isFormatting: false, source: action.payload };

    case 'FORMAT_ERROR':
      return { ...state, isFormatting: false, error: action.payload };

    case 'SET_EVENT_INDEX':
      return { ...state, currentEventIndex: action.payload };

    case 'PLAY':
      // Reset to beginning when starting playback
      return { ...state, isPlaying: true, currentEventIndex: 0 };

    case 'PAUSE':
      return { ...state, isPlaying: false };

    case 'STEP_FORWARD':
      if (state.currentEventIndex < state.traceEvents.length - 1) {
        return { ...state, currentEventIndex: state.currentEventIndex + 1 };
      }
      return { ...state, isPlaying: false };

    case 'STEP_BACK':
      if (state.currentEventIndex > 0) {
        return { ...state, currentEventIndex: state.currentEventIndex - 1 };
      }
      return state;

    case 'RESET': {
      // Reset to final state (last event)
      const lastIdx = state.traceEvents.length > 0 ? state.traceEvents.length - 1 : 0;
      return { ...state, currentEventIndex: lastIdx, isPlaying: false };
    }

    case 'SET_SPEED':
      return { ...state, playbackSpeed: action.payload };

    case 'SET_GRAPH_MODE':
      return { ...state, graphMode: action.payload };

    case 'SET_ACTIVE_NODE':
      return { ...state, activeNodeId: action.payload };

    default:
      return state;
  }
}

export default function App() {
  const [state, dispatch] = useReducer(appReducer, initialState);
  const [appMode, setAppMode] = useState<'snippet' | 'repo'>('snippet');
  const [language, setLanguage] = useState<Language>('python');

  // Handle language change - switch default code
  const handleLanguageChange = useCallback((newLang: Language) => {
    setLanguage(newLang);
    dispatch({ type: 'SET_SOURCE', payload: DEFAULT_CODE[newLang] });
    // Clear analysis results when switching languages
    dispatch({ type: 'RUN_SUCCESS', payload: { stdout: '', stderr: '', events: [], terminated: false, reason: null } });
  }, []);

  const handleAnalyze = useCallback(async () => {
    dispatch({ type: 'ANALYZE_START' });
    try {
      // Client-side parsing with Tree-sitter
      const tree = await parse(state.source, language);
      const astGraph = convertToGraph(tree, language);
      const callGraph = extractCallGraph(tree, language);
      const complexity = analyzeComplexity(tree, language);

      dispatch({
        type: 'ANALYZE_SUCCESS',
        payload: { ast: astGraph, callGraph, complexity },
      });

      // Run code only for executable languages (backend required)
      if (EXECUTABLE_LANGUAGES.has(language)) {
        dispatch({ type: 'RUN_START' });
        let runResponse;
        if (language === 'python') {
          runResponse = await runCode(state.source);
        } else if (language === 'typescript') {
          runResponse = await runTsCode(state.source);
        } else if (language === 'go') {
          runResponse = await runGoCode(state.source);
        } else if (language === 'cpp') {
          runResponse = await runCppCode(state.source);
        } else if (language === 'java') {
          runResponse = await runJavaCode(state.source);
        } else if (language === 'rust') {
          runResponse = await runRustCode(state.source);
        } else {
          runResponse = await runJsCode(state.source);
        }
        dispatch({ type: 'RUN_SUCCESS', payload: runResponse });
      }
    } catch (error) {
      dispatch({ type: 'ANALYZE_ERROR', payload: String(error) });
    }
  }, [state.source, language]);

  const handleFormat = useCallback(async () => {
    dispatch({ type: 'FORMAT_START' });
    try {
      const response = await formatCode(state.source);
      if (response.success) {
        dispatch({ type: 'FORMAT_SUCCESS', payload: response.code });
        if (response.error) {
          // Show warning but still use formatted code
          dispatch({ type: 'FORMAT_ERROR', payload: response.error });
        }
      } else {
        dispatch({ type: 'FORMAT_ERROR', payload: response.error || 'Format failed' });
      }
    } catch (error) {
      dispatch({ type: 'FORMAT_ERROR', payload: String(error) });
    }
  }, [state.source]);

  // Playback timer
  useEffect(() => {
    if (!state.isPlaying) return;

    const interval = 500 / state.playbackSpeed;
    const timer = setInterval(() => {
      dispatch({ type: 'STEP_FORWARD' });
    }, interval);

    return () => clearInterval(timer);
  }, [state.isPlaying, state.playbackSpeed]);

  // Auto-stop at end
  useEffect(() => {
    if (state.currentEventIndex >= state.traceEvents.length - 1 && state.traceEvents.length > 0) {
      dispatch({ type: 'PAUSE' });
    }
  }, [state.currentEventIndex, state.traceEvents.length]);

  // Get current line from trace event
  const currentEvent = state.traceEvents[state.currentEventIndex];
  const activeLine = currentEvent?.line ?? null;

  // Find active node based on current line
  const activeNodeId = state.astNodes.find(n => n.line === activeLine)?.id ?? null;

  // Get graph data based on mode
  const graphNodes = state.graphMode === 'ast'
    ? state.astNodes
    : state.callNodes.map(n => ({ ...n, label: n.id, column: 0 }));

  const graphEdges = state.graphMode === 'ast'
    ? state.astEdges
    : state.callEdges.map(e => ({ ...e, type: e.isRecursive ? 'recursive' : 'calls' }));

  // Extract dict variables for HashMap visualization
  const isShowingFinalState = state.currentEventIndex === state.traceEvents.length - 1 && !state.isPlaying;
  const hasRun = state.traceEvents.length > 0;

  // Calculate the final state of all dicts seen throughout execution
  const finalDictState = useMemo(() => {
    const allDicts: Record<string, Record<string, unknown>> = {};

    // Scan through all events to find all dict variables and their final values
    for (const event of state.traceEvents) {
      if (event.locals) {
        for (const [name, value] of Object.entries(event.locals)) {
          if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
            allDicts[name] = value as Record<string, unknown>;
          }
        }
      }
    }
    return allDicts;
  }, [state.traceEvents]);

  // Get current step's locals for step-by-step view
  const currentLocals = currentEvent?.locals ?? {};
  const previousEvent = state.currentEventIndex > 0 ? state.traceEvents[state.currentEventIndex - 1] : null;
  const previousLocals = previousEvent?.locals ?? {};

  const dictVars = useMemo(() => {
    if (isShowingFinalState) {
      // Show final state of all dicts
      return Object.entries(finalDictState).map(([name, value]) => ({
        name,
        value,
        previousValue: undefined, // No animation for final state
      }));
    } else {
      // Show current step's dicts
      return Object.entries(currentLocals)
        .filter(([_, v]) => typeof v === 'object' && v !== null && !Array.isArray(v))
        .map(([name, value]) => ({
          name,
          value: value as Record<string, unknown>,
          previousValue: previousLocals[name] as Record<string, unknown> | undefined,
        }));
    }
  }, [isShowingFinalState, finalDictState, currentLocals, previousLocals]);

  // Calculate the final state of all arrays seen throughout execution
  const finalArrayState = useMemo(() => {
    const allArrays: Record<string, unknown[]> = {};

    for (const event of state.traceEvents) {
      if (event.locals) {
        for (const [name, value] of Object.entries(event.locals)) {
          if (Array.isArray(value)) {
            allArrays[name] = value;
          }
        }
      }
    }
    return allArrays;
  }, [state.traceEvents]);

  // Extract array variables for visualization
  const arrayVars = useMemo(() => {
    if (isShowingFinalState) {
      return Object.entries(finalArrayState).map(([name, value]) => ({
        name,
        value,
        previousValue: undefined,
      }));
    } else {
      return Object.entries(currentLocals)
        .filter(([_, v]) => Array.isArray(v))
        .map(([name, value]) => ({
          name,
          value: value as unknown[],
          previousValue: previousLocals[name] as unknown[] | undefined,
        }));
    }
  }, [isShowingFinalState, finalArrayState, currentLocals, previousLocals]);

  // Extract index variables for array highlighting
  const activeIndices = useMemo(() => {
    if (isShowingFinalState) return [];
    return extractIndexVariables(currentLocals as Record<string, unknown>);
  }, [isShowingFinalState, currentLocals]);

  return (
    <div className="app">
      <header className="header">
        <h1>Code Visualizer</h1>

        {/* Language Selector */}
        {appMode === 'snippet' && (
          <div className="language-tabs">
            {SUPPORTED_LANGUAGES.map((lang) => (
              <button
                key={lang}
                className={`${language === lang ? 'active' : ''} ${!EXECUTABLE_LANGUAGES.has(lang) ? 'analysis-only' : ''}`}
                onClick={() => handleLanguageChange(lang)}
                title={EXECUTABLE_LANGUAGES.has(lang) ? undefined : 'Analysis only (no execution)'}
              >
                {LANGUAGE_LABELS[lang]}
              </button>
            ))}
          </div>
        )}

        {/* App Mode Selector */}
        <div className="app-mode-tabs">
          <button
            className={appMode === 'snippet' ? 'active' : ''}
            onClick={() => setAppMode('snippet')}
          >
            Code Snippet
          </button>
          <button
            className={appMode === 'repo' ? 'active' : ''}
            onClick={() => setAppMode('repo')}
          >
            Repo Review
          </button>
        </div>

        {/* Graph Mode Tabs - only shown in snippet mode */}
        {appMode === 'snippet' && (
          <div className="mode-tabs">
            <button
              className={state.graphMode === 'ast' ? 'active' : ''}
              onClick={() => dispatch({ type: 'SET_GRAPH_MODE', payload: 'ast' })}
            >
              AST
            </button>
            <button
              className={state.graphMode === 'call' ? 'active' : ''}
              onClick={() => dispatch({ type: 'SET_GRAPH_MODE', payload: 'call' })}
            >
              Call Graph
            </button>
            <button
              className={state.graphMode === 'hashmap' ? 'active' : ''}
              onClick={() => dispatch({ type: 'SET_GRAPH_MODE', payload: 'hashmap' })}
            >
              HashMap
            </button>
            <button
              className={state.graphMode === 'trace' ? 'active' : ''}
              onClick={() => dispatch({ type: 'SET_GRAPH_MODE', payload: 'trace' })}
            >
              Trace
            </button>
            <button
              className={state.graphMode === 'array' ? 'active' : ''}
              onClick={() => dispatch({ type: 'SET_GRAPH_MODE', payload: 'array' })}
            >
              Array
            </button>
          </div>
        )}
      </header>

      {/* Conditional rendering based on app mode */}
      {appMode === 'repo' ? (
        <RepoReviewMode />
      ) : (
        <>
          <Controls
            onAnalyze={handleAnalyze}
            onFormat={handleFormat}
            onPlay={() => dispatch({ type: 'PLAY' })}
            onPause={() => dispatch({ type: 'PAUSE' })}
            onStepForward={() => dispatch({ type: 'STEP_FORWARD' })}
            onStepBack={() => dispatch({ type: 'STEP_BACK' })}
            onStop={() => dispatch({ type: 'RESET' })}
            onSpeedChange={(speed) => dispatch({ type: 'SET_SPEED', payload: speed })}
            isPlaying={state.isPlaying}
            isAnalyzing={state.isAnalyzing}
            isRunning={state.isRunning}
            isFormatting={state.isFormatting}
            currentStep={state.currentEventIndex + 1}
            totalSteps={state.traceEvents.length}
            speed={state.playbackSpeed}
            hasEvents={state.traceEvents.length > 0}
          />

          <div className="main-layout">
            <div className="left-col">
              <div className="panel code-panel">
                <div className="panel-header">Code Editor</div>
                <div className="editor-container">
                  <CodeEditor
                    value={state.source}
                    onChange={(value) => dispatch({ type: 'SET_SOURCE', payload: value })}
                    activeLine={activeLine}
                    readOnly={state.isPlaying}
                    language={language}
                  />
                </div>
              </div>
            </div>

            <div className="right-col">
              {state.graphMode === 'hashmap' ? (
                <div className="panel graph-panel hashmap-tab-panel">
                  <div className="panel-header">
                    HashMap Visualization
                    {state.traceEvents.length > 0 && (
                      <span className="hashmap-state-indicator">
                        {state.currentEventIndex === state.traceEvents.length - 1 && !state.isPlaying
                          ? '(Final State)'
                          : `(Step ${state.currentEventIndex + 1}/${state.traceEvents.length})`}
                      </span>
                    )}
                  </div>
                  <div className="hashmap-container">
                    {dictVars.length > 0 ? (
                      dictVars.map(({ name, value, previousValue }) => (
                        <HashMapView
                          key={name}
                          variableName={name}
                          data={value}
                          previousData={previousValue}
                        />
                      ))
                    ) : (
                      <div className="hashmap-empty-state">
                        {!hasRun ? (
                          <>
                            <p>Click <strong>Analyze</strong> to run your code</p>
                            <p className="hashmap-hint">Dict/HashMap variables will be visualized here after execution.</p>
                          </>
                        ) : (
                          <>
                            <p>No dict/HashMap variables found</p>
                            <p className="hashmap-hint">Your code didn't create any dict variables, or they were empty.</p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : state.graphMode === 'trace' ? (
                <div className="panel graph-panel trace-tab-panel">
                  <div className="panel-header">
                    Execution Trace
                    {state.traceEvents.length > 0 && (
                      <span className="trace-state-indicator">
                        (Step {state.currentEventIndex + 1}/{state.traceEvents.length})
                      </span>
                    )}
                  </div>
                  <TraceTable
                    events={state.traceEvents}
                    currentEventIndex={state.currentEventIndex}
                    onRowClick={(index) => dispatch({ type: 'SET_EVENT_INDEX', payload: index })}
                  />
                </div>
              ) : state.graphMode === 'array' ? (
                <div className="panel graph-panel array-tab-panel">
                  <div className="panel-header">
                    Array Visualization
                    {state.traceEvents.length > 0 && (
                      <span className="array-state-indicator">
                        {state.currentEventIndex === state.traceEvents.length - 1 && !state.isPlaying
                          ? '(Final State)'
                          : `(Step ${state.currentEventIndex + 1}/${state.traceEvents.length})`}
                      </span>
                    )}
                  </div>
                  <div className="array-container">
                    {arrayVars.length > 0 ? (
                      arrayVars.map(({ name, value, previousValue }) => (
                        <ArrayView
                          key={name}
                          variableName={name}
                          data={value}
                          activeIndices={activeIndices}
                          previousData={previousValue}
                        />
                      ))
                    ) : (
                      <div className="array-empty-state">
                        {!hasRun ? (
                          <>
                            <p>Click <strong>Analyze</strong> to run your code</p>
                            <p className="array-hint">Array variables will be visualized here after execution.</p>
                          </>
                        ) : (
                          <>
                            <p>No array variables found</p>
                            <p className="array-hint">Your code didn't use any list/array variables.</p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="panel graph-panel">
                  <div className="panel-header">
                    {state.graphMode === 'ast' ? 'Abstract Syntax Tree' : 'Call Graph'}
                  </div>
                  <div className="graph-container">
                    <GraphView
                      nodes={graphNodes}
                      edges={graphEdges}
                      mode={state.graphMode}
                      activeNodeId={activeNodeId}
                      onNodeClick={(id) => dispatch({ type: 'SET_ACTIVE_NODE', payload: id })}
                    />
                  </div>
                </div>
              )}

              {state.complexity && (
                <div className="panel complexity-panel">
                  <div className="panel-header">Complexity Analysis</div>
                  <div className="complexity-content">
                    <div className="complexity-value">{state.complexity.complexity}</div>
                    <div className="complexity-confidence">
                      Confidence: <span className={`confidence-${state.complexity.confidence}`}>
                        {state.complexity.confidence}
                      </span>
                    </div>
                    <div className="complexity-reasoning">{state.complexity.reasoning}</div>
                    {state.complexity.assumptions.length > 0 && (
                      <div className="complexity-assumptions">
                        <strong>Assumptions:</strong>
                        <ul>
                          {state.complexity.assumptions.map((a, i) => (
                            <li key={i}>{a}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <ConsolePanel
            stdout={state.stdout}
            stderr={state.stderr}
            onClear={() => dispatch({ type: 'RUN_SUCCESS', payload: { stdout: '', stderr: '', events: [], terminated: false, reason: null } })}
          />

          {state.error && (
            <div className="error-panel">
              <div className={`error ${state.error.startsWith('Warning') ? 'warning' : ''}`}>
                {state.error}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
