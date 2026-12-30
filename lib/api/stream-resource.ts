import { apiClient } from '@/lib/api/client';
import type { ResourceEndpoints } from '@/lib/api/endpoints';
import { ApiError, isApiError, isNotFoundError } from '@/lib/api/errors';
import {
  runErrorInterceptors,
  runRequestInterceptors,
  runResponseInterceptors,
} from '@/lib/api/interceptors';
import { getResourceId, asRecord } from '@/lib/api/resource-utils';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { recordApiMetric, reportError } from '@/lib/observability';

function tryParseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return undefined;
  }
}

const IGNORED_SSE_EVENTS = new Set([
  'metadata',
  'meta',
  'done',
  'complete',
  'completed',
  'end',
  'start',
  'heartbeat',
  'ping',
  'keepalive',
  'info',
  'error',
]);

const STREAM_BATCH_ARRAY_KEYS = ['data', 'Data', 'items', 'resources', 'rows', 'batch'] as const;
const STREAM_CONTROL_META_KEYS = [
  'totalItems',
  'returnedItems',
  'totalBatches',
  'startingOffset',
  'requestedBatchCount',
  'batchIndex',
  'batchSize',
  'hasMore',
  'contentKeys',
] as const;

export function isStreamControlEnvelope(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (STREAM_BATCH_ARRAY_KEYS.some((key) => Array.isArray(record[key]))) {
    return true;
  }
  const hasResourceIdentity = (
    'id' in record
    || 'ID' in record
    || 'resourceId' in record
    || 'resource_id' in record
    || 'inner_content' in record
    || 'innerContent' in record
  );
  if (hasResourceIdentity) {
    return false;
  }
  return STREAM_CONTROL_META_KEYS.some((key) => key in record);
}

function consumeStreamingLine(
  line: string,
  state: { eventName: string },
): unknown {
  const trimmed = line.trim();
  if (!trimmed) {
    state.eventName = '';
    return undefined;
  }
  if (trimmed.startsWith(':')) return undefined;
  if (trimmed.startsWith('event:')) {
    state.eventName = trimmed.slice(6).trim().toLowerCase();
    return undefined;
  }
  if (trimmed.startsWith('id:') || trimmed.startsWith('retry:')) {
    return undefined;
  }
  if (state.eventName && IGNORED_SSE_EVENTS.has(state.eventName)) {
    return undefined;
  }
  const payload = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed;
  if (!payload || payload === '[DONE]') return undefined;
  return tryParseJson(payload) ?? payload;
}

export function extractStreamRows(payload: unknown, _depth = 0): unknown[] {
  if (_depth > 8 || payload === undefined || payload === null) return [];
  if (typeof payload === 'string') {
    if (_depth > 0) return [];
    const parsed = parseStreamedPayload(payload);
    if (parsed === payload || typeof parsed === 'string') return [];
    return extractStreamRows(parsed, _depth + 1);
  }
  if (Array.isArray(payload)) {
    // Handle Rust tuple [rows, count]
    if (payload.length === 2 && Array.isArray(payload[0]) && typeof payload[1] === 'number') {
      return payload[0];
    }
    return payload;
  }
  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const candidate = record.data ?? record.Data ?? record.items ?? record.resources ?? record.rows ?? record.batch;
    if (Array.isArray(candidate)) {
      return candidate;
    }
    if (candidate && typeof candidate === 'object') {
      return extractStreamRows(candidate, _depth + 1);
    }
    if ('id' in record || 'inner_content' in record || 'innerContent' in record) {
      return [record];
    }
  }
  return [];
}

export function parseStreamedPayload(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const direct = tryParseJson(trimmed);
  if (direct !== undefined) {
    return direct;
  }

  // Fallback: NDJSON or SSE line-delimited payloads
  const rows: unknown[] = [];
  const state = { eventName: '' };
  const lines = trimmed.split(/\r?\n/u);
  for (const line of lines) {
    const item = consumeStreamingLine(line, state);
    if (item === undefined) continue;
    // Plain-text non-JSON lines are not stream rows; skip recursing into extractStreamRows(string)
    // to prevent mutual infinite recursion / RangeError stack overflow.
    if (typeof item === 'string') continue;
    const nested = extractStreamRows(item, 1);
    if (nested.length > 0) {
      rows.push(...nested);
    } else if (!isStreamControlEnvelope(item)) {
      rows.push(item);
    }
  }

  return rows.length > 0 ? rows : trimmed;
}

export async function readStreamResponse(
  response: Response,
  onBatch?: (rows: unknown[]) => void,
): Promise<unknown> {
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const isStreaming = Boolean(response.body)
    && (contentType.includes('ndjson') || contentType.includes('event-stream') || Boolean(onBatch));

  if (!isStreaming || !response.body) {
    const text = await response.text();
    if (!text.trim()) return undefined;
    const parsed = parseStreamedPayload(text);
    if (onBatch) {
      const rows = extractStreamRows(parsed);
      if (rows.length > 0) onBatch(rows);
    }
    return parsed;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  let rawText = '';
  const streamedRows: unknown[] = [];
  let sawMultipleLines = false;
  const sseState = { eventName: '' };

  const collectStreamItem = (item: unknown, target: unknown[]) => {
    const extracted = extractStreamRows(item);
    if (extracted.length > 0) {
      streamedRows.push(...extracted);
      target.push(...extracted);
      return;
    }
    if (!isStreamControlEnvelope(item)) {
      streamedRows.push(item);
      target.push(item);
    }
  };

  const processBuffer = (flushAll = false) => {
    if (!buffered.includes('\n')) {
      if (!flushAll) return;
      const tail = consumeStreamingLine(buffered, sseState);
      buffered = '';
      if (tail !== undefined) {
        const batch: unknown[] = [];
        collectStreamItem(tail, batch);
        if (batch.length > 0) {
          onBatch?.(batch);
        }
      }
      return;
    }

    const lines = buffered.split(/\r?\n/u);
    buffered = flushAll ? '' : (lines.pop() ?? '');
    if (lines.length > 1) sawMultipleLines = true;

    const batch: unknown[] = [];
    for (const line of lines) {
      const item = consumeStreamingLine(line, sseState);
      if (item !== undefined) {
        collectStreamItem(item, batch);
      }
    }
    if (batch.length > 0) {
      onBatch?.(batch);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      const tailText = decoder.decode();
      rawText += tailText;
      buffered += tailText;
      processBuffer(true);
      break;
    }
    const chunkText = decoder.decode(value, { stream: true });
    rawText += chunkText;
    buffered += chunkText;
    processBuffer(false);
  }

  if (!sawMultipleLines) {
    const direct = tryParseJson(rawText);
    if (direct !== undefined) {
      return direct;
    }
  }

  return streamedRows.length > 0 ? streamedRows : parseStreamedPayload(rawText);
}

export interface FetchAllResourceOptions {
  signal?: AbortSignal;
  headers?: HeadersInit;
  isEmptyError?: (error: unknown) => boolean;
}

export interface SearchResourceOptions {
  field: string;
  value: string;
  limit?: number | 'all';
  signal?: AbortSignal;
  isEmptyError?: (error: unknown) => boolean;
}

function normalizeHeadersInit(headers?: HeadersInit): Record<string, string> | undefined {
  if (!headers) return undefined;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    const record: Record<string, string> = {};
    headers.forEach((value, key) => {
      record[key] = value;
    });
    return Object.keys(record).length > 0 ? record : undefined;
  }
  if (Array.isArray(headers)) {
    const record: Record<string, string> = {};
    for (const [key, value] of headers) {
      if (key) record[key] = value;
    }
    return Object.keys(record).length > 0 ? record : undefined;
  }
  const entries = Object.entries(headers).filter(([, value]) => typeof value === 'string' && value.length > 0);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function deduplicateRowsById(rows: readonly unknown[]): unknown[] {
  const uniqueRows: unknown[] = [];
  const seenIds = new Set<string>();
  for (const row of rows) {
    const record = asRecord(row);
    const id = record ? getResourceId(record) : null;
    if (id) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    }
    uniqueRows.push(row);
  }
  return uniqueRows;
}

export async function fetchAllResourceRows(
  resource: Pick<ResourceEndpoints, 'list'>,
  options: FetchAllResourceOptions = {},
): Promise<unknown[]> {
  const isEmptyError = options.isEmptyError ?? isNotFoundError;
  const headers = normalizeHeadersInit(options.headers);
  let payload: unknown;
  try {
    payload = await apiClient.get<unknown>(resource.list(), {
      signal: options.signal,
      ...(headers ? { headers } : {}),
    });
  } catch (error) {
    if (isEmptyError(error)) {
      return [];
    }
    throw error;
  }
  return deduplicateRowsById(extractStreamRows(payload));
}

export async function searchResourceFast(
  resource: Pick<ResourceEndpoints, 'search'>,
  options: SearchResourceOptions,
): Promise<unknown[]> {
  const limit = options.limit === 'all' ? 'all' : Math.max(1, options.limit ?? 50);
  const isEmptyError = options.isEmptyError ?? isNotFoundError;
  let payload: unknown;
  try {
    payload = await apiClient.get<unknown>(
      resource.search(options.field, options.value, limit),
      { signal: options.signal },
    );
  } catch (error) {
    if (isEmptyError(error)) {
      return [];
    }
    throw error;
  }
  return deduplicateRowsById(extractStreamRows(payload));
}

export interface StreamReadResourceOptions {
  batchSize?: number | 'none';
  offset?: number | 'none' | 'all';
  batchCount?: number | 'all' | 'none';
  signal?: AbortSignal;
  onBatch?: (accumulatedRows: unknown[], newRows: unknown[]) => void;
  isEmptyError?: (error: unknown) => boolean;
}

export interface StreamSearchResourceOptions {
  field: string;
  value: string;
  limit?: number;
  offset?: number;
  signal?: AbortSignal;
  onBatch?: (accumulatedRows: unknown[], newRows: unknown[]) => void;
  isEmptyError?: (error: unknown) => boolean;
}

function streamNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function isStreamAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function isFallbackStatus(status: number): boolean {
  return status === 404 || status === 405 || status === 501;
}

async function executeProgressiveStream(options: {
  path: string;
  accept: string;
  signal?: AbortSignal;
  onBatch?: (accumulatedRows: unknown[], newRows: unknown[]) => void;
  fallback: () => Promise<unknown[]>;
}): Promise<unknown[]> {
  const startedAt = streamNowMs();
  const seenIds = new Set<string>();
  const accumulated: unknown[] = [];

  const appendBatch = (rawBatch: unknown[]) => {
    const added: unknown[] = [];
    for (const row of rawBatch) {
      const record = asRecord(row);
      const id = record ? getResourceId(record) : null;
      if (id) {
        if (seenIds.has(id)) continue;
        seenIds.add(id);
      }
      accumulated.push(row);
      added.push(row);
    }
    if (added.length > 0) {
      options.onBatch?.(accumulated.slice(), added);
    }
  };

  try {
    const intercepted = await runRequestInterceptors({
      path: options.path,
      url: `/backend-api/${options.path.replace(/^\/+/u, '')}`,
      init: {
        method: 'GET',
        signal: options.signal,
        headers: {
          Accept: options.accept,
        },
      },
    });

    const response = await authenticatedFetch(intercepted.url, intercepted.init);
    const durationMs = streamNowMs() - startedAt;

    recordApiMetric({
      path: intercepted.path,
      method: 'GET',
      status: response.status,
      durationMs,
      deduplicated: false,
      ok: response.ok,
    });
    runResponseInterceptors({
      path: intercepted.path,
      method: 'GET',
      response,
      durationMs,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      if (isFallbackStatus(response.status)) {
        const fallbackRows = await options.fallback();
        if (fallbackRows.length > 0) {
          options.onBatch?.(fallbackRows, fallbackRows);
        }
        return fallbackRows;
      }

      const apiError = new ApiError(
        `Request failed (${response.status})${body ? `: ${body.slice(0, 300)}` : ''}`,
        response.status,
        body || undefined,
      );
      runErrorInterceptors({
        path: intercepted.path,
        method: 'GET',
        error: apiError,
        durationMs,
      });
      if (response.status >= 500) {
        reportError(apiError, {
          path: intercepted.path,
          method: 'GET',
          status: response.status,
          durationMs,
          handled: true,
        });
      }
      throw apiError;
    }

    const payload = await readStreamResponse(response, appendBatch);
    if (accumulated.length === 0) {
      const rows = deduplicateRowsById(extractStreamRows(payload));
      if (rows.length > 0) {
        options.onBatch?.(rows, rows);
      }
      return rows;
    }
    return accumulated;
  } catch (error) {
    if (isStreamAbortError(error)) {
      throw error;
    }
    if (isApiError(error) && (error.status === 401 || error.status === 403)) {
      throw error;
    }
    if (accumulated.length === 0) {
      return await options.fallback().then((fallbackRows) => {
        if (fallbackRows.length > 0) {
          options.onBatch?.(fallbackRows, fallbackRows);
        }
        return fallbackRows;
      });
    }
    throw error;
  }
}

export async function streamReadResource(
  resource: Pick<ResourceEndpoints, 'streamRead' | 'list'>,
  options: StreamReadResourceOptions = {},
): Promise<unknown[]> {
  const path = resource.streamRead(
    options.batchSize ?? 100,
    options.offset ?? 'none',
    options.batchCount ?? 'all',
  );
  return executeProgressiveStream({
    path,
    accept: 'text/event-stream, application/x-ndjson, application/json',
    signal: options.signal,
    onBatch: options.onBatch,
    fallback: () => fetchAllResourceRows(resource, {
      signal: options.signal,
      isEmptyError: options.isEmptyError,
    }),
  });
}

export async function streamSearchResource(
  resource: Pick<ResourceEndpoints, 'streamSearch' | 'search'>,
  options: StreamSearchResourceOptions,
): Promise<unknown[]> {
  const limit = Math.max(1, options.limit ?? 100);
  const offset = Math.max(0, options.offset ?? 0);
  const path = resource.streamSearch(options.field, options.value, limit, offset);
  return executeProgressiveStream({
    path,
    accept: 'application/x-ndjson, text/event-stream, application/json',
    signal: options.signal,
    onBatch: options.onBatch,
    fallback: () => searchResourceFast(resource, {
      field: options.field,
      value: options.value,
      limit: 'all',
      signal: options.signal,
      isEmptyError: options.isEmptyError,
    }),
  });
}

/**
 * Coalesces intermediate SSE/NDJSON batch callbacks while flushing the very
 * first batch immediately so tables render page 1 without waiting for EOF.
 */
export async function streamWithThrottledFlush<T>(options: {
  signal?: AbortSignal;
  throttleMs?: number;
  onFlush: (value: T) => void;
  run: (emitBatch: (value: T) => void) => Promise<T>;
}): Promise<T> {
  const throttleMs = options.throttleMs ?? 120;
  let hasFlushedFirst = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latestValue: T | undefined;
  let hasValue = false;

  const flush = () => {
    if (options.signal?.aborted || !hasValue) return;
    options.onFlush(latestValue as T);
  };

  try {
    return await options.run((value) => {
      if (options.signal?.aborted) return;
      latestValue = value;
      hasValue = true;
      if (!hasFlushedFirst) {
        hasFlushedFirst = true;
        flush();
        return;
      }
      if (!timer) {
        timer = setTimeout(() => {
          timer = null;
          flush();
        }, throttleMs);
      }
    });
  } finally {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}
