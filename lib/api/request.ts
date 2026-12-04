import { ApiError } from '@/lib/api/errors';
import {
  runErrorInterceptors,
  runRequestInterceptors,
  runResponseInterceptors,
} from '@/lib/api/interceptors';
import { getApiRequestContext } from '@/lib/api/request-context';
import { readStreamResponse } from '@/lib/api/stream-resource';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { recordApiMetric, reportError } from '@/lib/observability';

export function buildApiUrl(path: string): string {
  return `/backend-api/${path.replace(/^\/+/, '')}`;
}

function isStreamPath(path: string): boolean {
  const normalized = path.replace(/^\/+/, '').toLowerCase();
  return normalized.startsWith('streams/') || normalized.startsWith('tqms/stream_sync');
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function resolveAcceptHeader(headers: HeadersInit | undefined): string {
  return new Headers(headers).get('accept') ?? 'application/json';
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function readHeaderCaseInsensitive(headers: HeadersInit | undefined, targetName: string): string {
  if (!headers) return '';
  const targetLower = targetName.toLowerCase();
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return headers.get(targetName)?.trim() ?? '';
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      if (key.toLowerCase() === targetLower && typeof value === 'string') {
        return value.trim();
      }
    }
    return '';
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === targetLower && typeof value === 'string') {
      return value.trim();
    }
  }
  return '';
}

const inFlightGetRequests = new Map<string, Promise<unknown>>();

async function executeApiRequest<T>(
  path: string,
  url: string,
  method: string,
  init: RequestInit,
): Promise<T> {
  const startedAt = nowMs();

  try {
    const response = await authenticatedFetch(url, init);
    const durationMs = nowMs() - startedAt;

    recordApiMetric({
      path,
      method,
      status: response.status,
      durationMs,
      deduplicated: false,
      ok: response.ok,
    });
    runResponseInterceptors({
      path,
      method,
      response,
      durationMs,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      let message = body;
      let parsedCode: string | undefined;
      let parsedPayload: unknown;

      try {
        const parsed = JSON.parse(body) as {
          detail?: string;
          message?: string;
          code?: string;
          error?: { message?: string; code?: string };
        };
        parsedPayload = parsed;
        parsedCode = parsed.error?.code ?? parsed.code;
        message = parsed.error?.message ?? parsed.detail ?? parsed.message ?? body;
        if (parsedCode && message !== body) {
          message = `${message} (${parsedCode})`;
        }
      } catch {
        // Keep original text if JSON parsing fails.
      }

      const apiError = new ApiError(
        `Request failed (${response.status})${message ? `: ${message.slice(0, 300)}` : ''}`,
        response.status,
        message || undefined,
        parsedCode,
        parsedPayload,
      );
      runErrorInterceptors({
        path,
        method,
        error: apiError,
        durationMs,
      });
      if (response.status >= 500) {
        reportError(apiError, { path, method, status: response.status, durationMs, handled: true });
      }
      throw apiError;
    }

    const contentType = (response.headers?.get?.('content-type') ?? '').toLowerCase();
    if (
      contentType.includes('ndjson')
      || contentType.includes('event-stream')
      || isStreamPath(path)
    ) {
      return (await readStreamResponse(response)) as T;
    }

    const payload = await response.text();

    if (!payload) {
      return undefined as T;
    }

    try {
      return JSON.parse(payload) as T;
    } catch {
      return payload as T;
    }
  } catch (error) {
    if (!(error instanceof ApiError)) {
      const durationMs = nowMs() - startedAt;
      recordApiMetric({
        path,
        method,
        status: 0,
        durationMs,
        deduplicated: false,
        ok: false,
      });
      runErrorInterceptors({
        path,
        method,
        error,
        durationMs,
      });
      if (!isAbortError(error)) {
        reportError(error, { path, method, durationMs, handled: true });
      }
    }
    throw error;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const initialInit: RequestInit = {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.headers ?? {}),
    },
  };

  const intercepted = await runRequestInterceptors({
    path,
    url: buildApiUrl(path),
    init: initialInit,
  });

  const method = (intercepted.init.method ?? 'GET').toUpperCase();
  const canDeduplicateGet = method === 'GET' && !intercepted.init.signal;

  if (!canDeduplicateGet) {
    return executeApiRequest<T>(intercepted.path, intercepted.url, method, intercepted.init);
  }

  const { tenantId, branchId } = getApiRequestContext();
  const explicitTenantId = readHeaderCaseInsensitive(intercepted.init.headers, 'x-tenant-id');
  const acceptHeader = resolveAcceptHeader(intercepted.init.headers);
  const requestKey = `${intercepted.url}::${acceptHeader}::${explicitTenantId || tenantId || ''}::${branchId ?? ''}`;

  const existing = inFlightGetRequests.get(requestKey);
  if (existing) {
    recordApiMetric({
      path: intercepted.path,
      method,
      status: 200,
      durationMs: 0,
      deduplicated: true,
      ok: true,
    });
    return existing as Promise<T>;
  }

  const requestPromise = executeApiRequest<T>(
    intercepted.path,
    intercepted.url,
    method,
    intercepted.init,
  ).finally(() => {
    inFlightGetRequests.delete(requestKey);
  });

  inFlightGetRequests.set(requestKey, requestPromise);
  return requestPromise;
}
