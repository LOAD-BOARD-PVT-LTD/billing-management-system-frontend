export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  context?: Record<string, unknown>;
}

export type ErrorReporter = (error: unknown, context?: Record<string, unknown>) => void;

const SENSITIVE_KEY_PATTERN = /password|token|authorization|secret|apikey|api_key|cookie/iu;
const MAX_SANITIZE_DEPTH = 5;

function sanitizeValue(
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (depth >= MAX_SANITIZE_DEPTH) {
    return '[Truncated]';
  }
  if (typeof value !== 'object') {
    return String(value);
  }
  if (seen.has(value)) {
    return '[Circular]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1, seen));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = '[REDACTED]';
    } else {
      sanitized[key] = sanitizeValue(item, depth + 1, seen);
    }
  }
  return sanitized;
}

/**
 * Recursively redacts sensitive credentials and bounds depth/cycles before logging.
 */
export function sanitizeLogContext(
  context?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!context) return undefined;
  const result = sanitizeValue(context, 0, new WeakSet<object>());
  return result && typeof result === 'object' && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : undefined;
}

function isTestEnvironment(): boolean {
  return (
    typeof process !== 'undefined'
    && (process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT !== undefined)
  );
}

function emitLog(
  level: LogLevel,
  scope: string,
  message: string,
  context?: Record<string, unknown>,
): void {
  if ((level === 'debug' || level === 'info') && isTestEnvironment()) {
    return;
  }

  const sanitizedContext = sanitizeLogContext(context);
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    scope,
    message,
    ...(sanitizedContext ? { context: sanitizedContext } : {}),
  };

  try {
    if (level === 'error') {
      if (!isTestEnvironment()) {
        console.error(JSON.stringify(entry));
      }
      return;
    }
    if (level === 'warn') {
      if (!isTestEnvironment()) {
        console.warn(JSON.stringify(entry));
      }
      return;
    }
    if (level === 'info') {
      console.info(JSON.stringify(entry));
      return;
    }
    console.debug(JSON.stringify(entry));
  } catch {
    // Logging must never throw.
  }
}

export interface ScopedLogger {
  debug: (message: string, context?: Record<string, unknown>) => void;
  info: (message: string, context?: Record<string, unknown>) => void;
  warn: (message: string, context?: Record<string, unknown>) => void;
  error: (message: string, context?: Record<string, unknown>) => void;
}

export function createLogger(scope: string): ScopedLogger {
  return {
    debug: (message, context) => emitLog('debug', scope, message, context),
    info: (message, context) => emitLog('info', scope, message, context),
    warn: (message, context) => emitLog('warn', scope, message, context),
    error: (message, context) => emitLog('error', scope, message, context),
  };
}

export const logger = createLogger('app');

const errorReporters = new Set<ErrorReporter>();

export function registerErrorReporter(reporter: ErrorReporter): () => void {
  errorReporters.add(reporter);
  return () => {
    errorReporters.delete(reporter);
  };
}

export function reportError(
  error: unknown,
  context?: Record<string, unknown>,
): void {
  const sanitizedContext = sanitizeLogContext(context);
  const errorMessage = error instanceof Error ? error.message : String(error);
  const logPayload = {
    ...(sanitizedContext ?? {}),
    error,
  };
  if (context?.handled === true) {
    logger.warn(errorMessage, logPayload);
  } else {
    logger.error(errorMessage, logPayload);
  }

  for (const reporter of errorReporters) {
    try {
      reporter(error, sanitizedContext);
    } catch {
      // Reporter failures must not cascade into application code.
    }
  }
}
