/**
 * Runtime exports for Python code execution.
 *
 * This module provides a unified interface for executing Python code,
 * supporting both client-side (Pyodide) and server-side (backend API) execution.
 */

export {
  initPyodide,
  runPythonClient,
  isPyodideReady,
  isPyodideInitializing,
  cleanupPyodide,
  getPyodideStatus,
} from './pyodide';
