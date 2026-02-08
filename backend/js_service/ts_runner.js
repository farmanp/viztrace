const esbuild = require('esbuild');
const { run } = require('./runner');

/**
 * Transpile TypeScript code to JavaScript using esbuild.
 * @param {string} tsCode - TypeScript source code
 * @returns {Promise<{success: boolean, code?: string, error?: object}>}
 */
async function transpile(tsCode) {
  try {
    const result = await esbuild.transform(tsCode, {
      loader: 'ts',
      target: 'es2020',
      format: 'cjs',
    });

    return {
      success: true,
      code: result.code,
      warnings: result.warnings,
    };
  } catch (error) {
    // Parse esbuild error format
    const errorInfo = {
      message: error.message,
    };

    if (error.errors && error.errors.length > 0) {
      const firstError = error.errors[0];
      errorInfo.message = firstError.text;
      errorInfo.line = firstError.location?.line;
      errorInfo.column = firstError.location?.column;
    }

    return {
      success: false,
      error: errorInfo,
    };
  }
}

/**
 * Transpile and run TypeScript code with tracing.
 * @param {string} tsCode - TypeScript source code
 * @param {number} timeout - Execution timeout in milliseconds
 * @returns {Promise<object>} Execution result with events, stdout, stderr
 */
async function runTs(tsCode, timeout = 2000) {
  // First, transpile TypeScript to JavaScript
  const transpileResult = await transpile(tsCode);

  if (!transpileResult.success) {
    return {
      success: false,
      error: transpileResult.error,
      events: [],
      stdout: '',
      stderr: `TypeScript compilation error: ${transpileResult.error.message}`,
      terminated: true,
      reason: 'compilation_error',
    };
  }

  // Run the transpiled JavaScript code
  const jsCode = transpileResult.code;
  const result = run(jsCode, timeout);

  // Add warnings if any
  if (transpileResult.warnings && transpileResult.warnings.length > 0) {
    const warningText = transpileResult.warnings.map((w) => w.text).join('\n');
    result.stderr = warningText + (result.stderr ? '\n' + result.stderr : '');
  }

  return result;
}

module.exports = { transpile, runTs };
