import type { AnalyzeResponse, RunResponse, ChangesResponse } from './types';

const API_BASE = 'http://localhost:8000';

export interface FormatResponse {
  code: string;
  success: boolean;
  error?: string;
}

export async function analyzeCode(code: string): Promise<AnalyzeResponse> {
  const response = await fetch(`${API_BASE}/analyze`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Analysis failed' }));
    throw new Error(error.detail || 'Analysis failed');
  }

  return response.json();
}

export async function runCode(code: string): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

export async function formatCode(code: string): Promise<FormatResponse> {
  const response = await fetch(`${API_BASE}/format`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Format failed' }));
    throw new Error(error.detail || 'Format failed');
  }

  return response.json();
}

// JavaScript/TypeScript Analysis API
export async function analyzeJsCode(code: string, typescript = false): Promise<AnalyzeResponse> {
  const response = await fetch(`${API_BASE}/analyze-js`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, typescript }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Analysis failed' }));
    throw new Error(error.detail || 'Analysis failed');
  }

  return response.json();
}

export async function runJsCode(code: string, timeout = 2000): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run-js`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, timeout }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

export async function runTsCode(code: string, timeout = 2000): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run-ts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, timeout }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

export async function runGoCode(code: string, timeout = 2000): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run-go`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, timeout }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

// C++ Execution API (GDB/MI based)
export async function runCppCode(code: string, timeout = 5000): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run-cpp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, timeout: timeout / 1000 }), // Backend expects seconds
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

// Java Execution API (AST instrumentation based)
export async function runJavaCode(code: string, timeout = 2000): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run-java`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, timeout }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

// Rust Execution API (AST macro injection based)
export async function runRustCode(code: string, timeout = 30000): Promise<RunResponse> {
  const response = await fetch(`${API_BASE}/run-rust`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ code, timeout }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Execution failed' }));
    throw new Error(error.detail || 'Execution failed');
  }

  return response.json();
}

// Repository Code Review API
export async function openRepo(path: string): Promise<{ head_sha: string; default_branch: string }> {
  const response = await fetch(`${API_BASE}/repo/open`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Failed to open repo' }));
    throw new Error(error.detail || 'Failed to open repo');
  }

  return response.json();
}

export async function listRefs(repoPath: string) {
  const response = await fetch(`${API_BASE}/repo/refs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo_path: repoPath }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Failed to list refs' }));
    throw new Error(error.detail || 'Failed to list refs');
  }

  return response.json();
}

export async function createSession(repoPath: string, baseRef: string, headRef: string) {
  const response = await fetch(`${API_BASE}/repo/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo_path: repoPath, base_ref: baseRef, head_ref: headRef }),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Failed to create session' }));
    throw new Error(error.detail || 'Failed to create session');
  }

  return response.json();
}

export async function getFile(sessionId: string, side: string, path: string): Promise<string> {
  const response = await fetch(
    `${API_BASE}/repo/file?session_id=${sessionId}&side=${side}&path=${encodeURIComponent(path)}`
  );

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Failed to get file' }));
    throw new Error(error.detail || 'Failed to get file');
  }

  const data = await response.json();
  return data.content;
}

export async function cleanupSession(sessionId: string): Promise<void> {
  const response = await fetch(`${API_BASE}/repo/cleanup?session_id=${encodeURIComponent(sessionId)}`, {
    method: 'POST',
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error || 'Failed to cleanup session');
  }
}

export async function getChanges(sessionId: string): Promise<ChangesResponse> {
  const response = await fetch(`${API_BASE}/repo/changes?session_id=${encodeURIComponent(sessionId)}`);

  if (!response.ok) {
    const error = await response.text();
    throw new Error(error || 'Failed to get changes');
  }

  return response.json();
}



