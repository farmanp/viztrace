const express = require('express');
const { parse, astToGraph, buildCallGraph, analyzeComplexity } = require('./parser');
const { instrument } = require('./instrumenter');
const { run } = require('./runner');
const { runTs } = require('./ts_runner');

const app = express();
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'js-analyzer' });
});

/**
 * POST /parse
 * Parse JavaScript/TypeScript code and return AST.
 *
 * Request: { code: string, typescript?: boolean }
 * Response: { success: boolean, ast?: object, error?: object }
 */
app.post('/parse', (req, res) => {
  const { code, typescript = false } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: { message: 'code is required' } });
  }

  const result = parse(code, typescript);
  res.json(result);
});

/**
 * POST /analyze
 * Full analysis: AST graph, call graph, complexity.
 *
 * Request: { code: string, typescript?: boolean }
 * Response: { success: boolean, ast?: object, callGraph?: object, complexity?: object, error?: object }
 */
app.post('/analyze', (req, res) => {
  const { code, typescript = false } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: { message: 'code is required' } });
  }

  const parseResult = parse(code, typescript);
  if (!parseResult.success) {
    return res.json(parseResult);
  }

  try {
    const astGraph = astToGraph(parseResult.ast);
    const callGraph = buildCallGraph(parseResult.ast);
    const complexity = analyzeComplexity(parseResult.ast);

    res.json({
      success: true,
      ast: astGraph,
      callGraph,
      complexity,
    });
  } catch (error) {
    res.json({
      success: false,
      error: { message: error.message },
    });
  }
});

/**
 * POST /instrument
 * Instrument code for tracing (for debugging/testing).
 *
 * Request: { code: string }
 * Response: { success: boolean, code?: string, error?: object }
 */
app.post('/instrument', (req, res) => {
  const { code } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: { message: 'code is required' } });
  }

  const result = instrument(code);
  res.json(result);
});

/**
 * POST /run
 * Execute JavaScript code with tracing.
 *
 * Request: { code: string, timeout?: number }
 * Response: { success: boolean, events: array, stdout: string, stderr: string, terminated?: boolean, reason?: string }
 */
app.post('/run', (req, res) => {
  const { code, timeout = 2000 } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: { message: 'code is required' } });
  }

  // Limit timeout to 10 seconds max
  const safeTimeout = Math.min(Math.max(timeout, 100), 10000);

  const result = run(code, safeTimeout);
  res.json(result);
});

/**
 * POST /run-ts
 * Execute TypeScript code with tracing (transpiles to JS first).
 *
 * Request: { code: string, timeout?: number }
 * Response: { success: boolean, events: array, stdout: string, stderr: string, terminated?: boolean, reason?: string }
 */
app.post('/run-ts', async (req, res) => {
  const { code, timeout = 2000 } = req.body;

  if (!code || typeof code !== 'string') {
    return res.status(400).json({ success: false, error: { message: 'code is required' } });
  }

  // Limit timeout to 10 seconds max
  const safeTimeout = Math.min(Math.max(timeout, 100), 10000);

  try {
    const result = await runTs(code, safeTimeout);
    res.json(result);
  } catch (error) {
    res.json({
      success: false,
      error: { message: error.message },
      events: [],
      stdout: '',
      stderr: `TypeScript execution error: ${error.message}`,
      terminated: true,
      reason: 'execution_error',
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Server error:', err);
  res.status(500).json({
    success: false,
    error: { message: 'Internal server error' },
  });
});

const PORT = process.env.JS_SERVICE_PORT || 3001;

app.listen(PORT, () => {
  console.log(`JS Analyzer Service running on http://localhost:${PORT}`);
});

module.exports = app;
