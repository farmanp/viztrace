const vm = require('vm');
const { instrument } = require('./instrumenter');

/**
 * Serialize a value for JSON output, handling circular references and special types.
 */
function serialize(value, depth = 0, seen = new WeakSet()) {
  const MAX_DEPTH = 3;
  const MAX_STRING_LENGTH = 100;
  const MAX_ARRAY_LENGTH = 50;
  const MAX_OBJECT_KEYS = 20;

  if (depth > MAX_DEPTH) {
    return '...';
  }

  if (value === null) return null;
  if (value === undefined) return undefined;

  const type = typeof value;

  if (type === 'number') {
    if (Number.isNaN(value)) return 'NaN';
    if (!Number.isFinite(value)) return value > 0 ? 'Infinity' : '-Infinity';
    return value;
  }

  if (type === 'boolean') return value;

  if (type === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      return value.substring(0, MAX_STRING_LENGTH) + '...';
    }
    return value;
  }

  if (type === 'bigint') {
    return value.toString() + 'n';
  }

  if (type === 'symbol') {
    return value.toString();
  }

  if (type === 'function') {
    return `[Function: ${value.name || 'anonymous'}]`;
  }

  if (type === 'object') {
    // Check for circular reference
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);

    // Handle arrays
    if (Array.isArray(value)) {
      const result = [];
      const len = Math.min(value.length, MAX_ARRAY_LENGTH);
      for (let i = 0; i < len; i++) {
        result.push(serialize(value[i], depth + 1, seen));
      }
      if (value.length > MAX_ARRAY_LENGTH) {
        result.push(`... (${value.length - MAX_ARRAY_LENGTH} more)`);
      }
      return result;
    }

    // Handle Map
    if (value instanceof Map) {
      const obj = { __type: 'Map', entries: [] };
      let count = 0;
      for (const [k, v] of value) {
        if (count >= MAX_OBJECT_KEYS) {
          obj.entries.push(['...', `(${value.size - count} more)`]);
          break;
        }
        obj.entries.push([serialize(k, depth + 1, seen), serialize(v, depth + 1, seen)]);
        count++;
      }
      return obj;
    }

    // Handle Set
    if (value instanceof Set) {
      const obj = { __type: 'Set', values: [] };
      let count = 0;
      for (const v of value) {
        if (count >= MAX_OBJECT_KEYS) {
          obj.values.push(`... (${value.size - count} more)`);
          break;
        }
        obj.values.push(serialize(v, depth + 1, seen));
        count++;
      }
      return obj;
    }

    // Handle Date
    if (value instanceof Date) {
      return { __type: 'Date', value: value.toISOString() };
    }

    // Handle RegExp
    if (value instanceof RegExp) {
      return { __type: 'RegExp', value: value.toString() };
    }

    // Handle Error
    if (value instanceof Error) {
      return { __type: 'Error', name: value.name, message: value.message };
    }

    // Handle plain objects
    const result = {};
    const keys = Object.keys(value);
    const len = Math.min(keys.length, MAX_OBJECT_KEYS);
    for (let i = 0; i < len; i++) {
      const key = keys[i];
      try {
        result[key] = serialize(value[key], depth + 1, seen);
      } catch (e) {
        result[key] = '[Error accessing property]';
      }
    }
    if (keys.length > MAX_OBJECT_KEYS) {
      result['...'] = `(${keys.length - MAX_OBJECT_KEYS} more properties)`;
    }
    return result;
  }

  return String(value);
}

/**
 * Run instrumented JavaScript code in a sandbox.
 * @param {string} code - Original source code
 * @param {number} timeout - Execution timeout in milliseconds
 * @returns {object} Execution result with events, stdout, stderr
 */
function run(code, timeout = 2000) {
  // Instrument the code
  const instrumented = instrument(code);
  if (!instrumented.success) {
    return {
      success: false,
      error: instrumented.error,
      events: [],
      stdout: '',
      stderr: '',
    };
  }

  const events = [];
  const stdout = [];
  const stderr = [];
  let eventCount = 0;
  const MAX_EVENTS = 10000;

  // Create sandbox context with limited globals
  const context = {
    // Trace function injected by instrumenter
    __trace: (event) => {
      if (eventCount >= MAX_EVENTS) return;
      eventCount++;

      // Serialize locals
      const serializedLocals = {};
      if (event.locals) {
        for (const [key, value] of Object.entries(event.locals)) {
          serializedLocals[key] = serialize(value);
        }
      }

      events.push({
        type: event.type,
        line: event.line,
        function: event.fn,
        locals: serializedLocals,
        return_value: event.value !== undefined ? serialize(event.value) : undefined,
      });
    },

    // Safe console
    console: {
      log: (...args) => {
        stdout.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      },
      error: (...args) => {
        stderr.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      },
      warn: (...args) => {
        stdout.push('[warn] ' + args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      },
      info: (...args) => {
        stdout.push(args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' '));
      },
    },

    // Safe built-ins
    Array,
    Object,
    String,
    Number,
    Boolean,
    Date,
    RegExp,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    ReferenceError,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    Promise,
    Math,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURI,
    encodeURIComponent,
    decodeURI,
    decodeURIComponent,
    undefined,
    NaN,
    Infinity,

    // Utility functions
    setTimeout: (fn, ms) => {
      // Simplified setTimeout - just run immediately for tracing purposes
      // Real async is complex; we provide sync-only tracing
      return 0;
    },
    clearTimeout: () => {},
    setInterval: () => {
      throw new Error('setInterval is not supported in sandbox');
    },
    clearInterval: () => {},
  };

  vm.createContext(context);

  try {
    vm.runInContext(instrumented.code, context, {
      timeout,
      filename: 'user_code.js',
    });

    return {
      success: true,
      events,
      stdout: stdout.join('\n'),
      stderr: stderr.join('\n'),
      terminated: false,
    };
  } catch (error) {
    let errorMessage = error.message;
    let terminated = false;
    let reason = null;

    if (error.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
      terminated = true;
      reason = 'timeout';
      errorMessage = `Execution timed out after ${timeout}ms`;
    } else if (error.name === 'RangeError' && error.message.includes('call stack')) {
      terminated = true;
      reason = 'recursion_limit';
      errorMessage = 'Maximum call stack size exceeded';
    }

    return {
      success: false,
      error: {
        message: errorMessage,
        name: error.name,
        stack: error.stack?.split('\n').slice(0, 5).join('\n'),
      },
      events,
      stdout: stdout.join('\n'),
      stderr: stderr.join('\n') + (stderr.length ? '\n' : '') + errorMessage,
      terminated,
      reason,
    };
  }
}

module.exports = { run, serialize };
