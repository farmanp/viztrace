// Re-export Language type from parsers
export type { Language } from './parsers/languageConfig';

// AST and Graph Types
export interface Node {
  id: string;
  type: string;
  label: string;
  line: number;
  column: number;
  start_offset?: number;
  end_offset?: number;
}

export interface Edge {
  source: string;
  target: string;
  type: string;
  line?: number;
  isRecursive?: boolean;
}

export interface Graph {
  nodes: Node[];
  edges: Edge[];
}

// Call Graph Types
export interface CallNode {
  id: string;
  type: string;
  line: number;
}

export interface CallEdge {
  source: string;
  target: string;
  line: number;
  isRecursive: boolean;
}

export interface CallGraph {
  nodes: CallNode[];
  edges: CallEdge[];
}

// Complexity Analysis
export interface Complexity {
  complexity: string;
  confidence: string;
  assumptions: string[];
  reasoning: string;
}

// Trace Events
export interface TraceEvent {
  type: 'line' | 'call' | 'return';
  line: number;
  function?: string;
  value?: string;
  locals?: Record<string, unknown>;
}

// API Responses
export interface AnalyzeResponse {
  ast: Graph;
  callGraph: CallGraph;
  complexity: Complexity;
}

export interface RunResponse {
  stdout: string;
  stderr: string;
  events: TraceEvent[];
  terminated: boolean;
  reason: string | null;
}

// App State
export interface AppState {
  source: string;
  astNodes: Node[];
  astEdges: Edge[];
  callNodes: CallNode[];
  callEdges: CallEdge[];
  complexity: Complexity | null;
  traceEvents: TraceEvent[];
  currentEventIndex: number;
  isPlaying: boolean;
  playbackSpeed: number;
  stdout: string;
  stderr: string;
  graphMode: 'ast' | 'call' | 'hashmap' | 'trace' | 'array';
  activeNodeId: string | null;
  isAnalyzing: boolean;
  isRunning: boolean;
  isFormatting: boolean;
  error: string | null;
}

export type AppAction =
  | { type: 'SET_SOURCE'; payload: string }
  | { type: 'ANALYZE_START' }
  | { type: 'ANALYZE_SUCCESS'; payload: AnalyzeResponse }
  | { type: 'ANALYZE_ERROR'; payload: string }
  | { type: 'RUN_START' }
  | { type: 'RUN_SUCCESS'; payload: RunResponse }
  | { type: 'RUN_ERROR'; payload: string }
  | { type: 'FORMAT_START' }
  | { type: 'FORMAT_SUCCESS'; payload: string }
  | { type: 'FORMAT_ERROR'; payload: string }
  | { type: 'SET_EVENT_INDEX'; payload: number }
  | { type: 'PLAY' }
  | { type: 'PAUSE' }
  | { type: 'STEP_FORWARD' }
  | { type: 'STEP_BACK' }
  | { type: 'RESET' }
  | { type: 'SET_SPEED'; payload: number }
  | { type: 'SET_GRAPH_MODE'; payload: 'ast' | 'call' | 'hashmap' | 'trace' | 'array' }
  | { type: 'SET_ACTIVE_NODE'; payload: string | null };

// Repository Code Review Types
export interface RepoInfo {
  head_sha: string;
  default_branch: string;
}

export interface RefInfo {
  name: string;
  sha: string;
}

export interface CommitInfo {
  sha: string;
  message: string;
  author: string;
  date: string;
}

export interface RepoSession {
  session_id: string;
  base_sha: string;
  head_sha: string;
  base_worktree: string;
  head_worktree: string;
}

export interface ChangedSymbol {
  name: string;
  qualified_name: string;
  kind: 'function' | 'class' | 'method';
  start_line: number;
  end_line: number;
  parent?: string;
  change_type: 'added' | 'modified' | 'deleted';
}

export interface ChangedFile {
  path: string;
  status: 'M' | 'A' | 'D';  // Modified, Added, Deleted
  changed_symbols: ChangedSymbol[];
}

export interface ChangesResponse {
  changed_files: ChangedFile[];
}


