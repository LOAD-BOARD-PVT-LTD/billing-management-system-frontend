import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { ApiError, isApiError, isNotFoundError } from '@/lib/api/errors';
import {
  runErrorInterceptors,
  runRequestInterceptors,
  runResponseInterceptors,
} from '@/lib/api/interceptors';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { recordApiMetric, reportError } from '@/lib/observability';

import type { TqmsVehicleTypeOption } from '@/features/vehicle/mappings/tqms-vehicle-type/types/tqms-vehicle-type.types';

export interface TqmsSyncStreamEvent {
  eventName: string;
  payload: unknown;
  receivedAt: string;
}

export interface TqmsSyncStreamOptions {
  batchSize?: number;
  concurrency?: number;
  signal?: AbortSignal;
  onEvent?: (event: TqmsSyncStreamEvent) => void;
  onTransportChange?: (transport: 'stream' | 'fallback') => void;
}

function getNestedArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) {
    return payload;
  }

  if (!payload || typeof payload !== 'object') {
    return [];
  }

  const record = payload as Record<string, unknown>;
  const candidateKeys = ['data', 'items', 'results', 'records', 'vehicleTypes', 'types', 'list', 'value'];

  for (const key of candidateKeys) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value;
    }
  }

  for (const value of Object.values(record)) {
    if (Array.isArray(value)) {
      return value;
    }
    if (value && typeof value === 'object') {
      const nested = getNestedArray(value);
      if (nested.length) {
        return nested;
      }
    }
  }

  return [];
}

function pickString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
  }

  return undefined;
}

function normalizeTqmsVehicleType(raw: unknown): TqmsVehicleTypeOption | null {
  if (typeof raw === 'string') {
    const value = raw.trim();
    if (!value) {
      return null;
    }

    return {
      id: value,
      name: value,
      code: value,
      category: undefined,
    };
  }

  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const record = raw as Record<string, unknown>;
  const name = pickString(record, ['vehicle_type', 'vehicleType', 'vehicleTypeName', 'name', 'typeName', 'label', 'title']) ?? pickString(record, ['description', 'typeDescription']);
  const code = pickString(record, ['code', 'vehicleTypeCode', 'typeCode', 'codeValue']) ?? pickString(record, ['id', 'vehicleTypeId', 'tqmsVehicleTypeId', 'typeId', 'vehicle_type']);
  const id = pickString(record, ['id', 'vehicleTypeId', 'tqmsVehicleTypeId', 'typeId', 'vehicle_type', 'code', 'vehicleTypeCode', 'typeCode']) ?? name ?? code;
  const category = pickString(record, ['category', 'vehicleCategory', 'typeCategory', 'categoryName', 'group']);
  const rawVehicleCount = record.vehicle_count ?? record.vehicleCount ?? record.count;
  const vehicleCount = rawVehicleCount === undefined ? undefined : Number(rawVehicleCount);

  if (!name && !code && !id) {
    return null;
  }

  return {
    id: id ?? name ?? code ?? 'unknown',
    name: name ?? code ?? id ?? 'Unknown vehicle type',
    code: code ?? id ?? name ?? 'N/A',
    category: category ?? undefined,
    vehicleCount: vehicleCount !== undefined && Number.isFinite(vehicleCount) ? vehicleCount : undefined,
  };
}

function normalizeTqmsVehicleTypeList(payload: unknown): TqmsVehicleTypeOption[] {
  const candidates = getNestedArray(payload);

  if (!candidates.length) {
    return [];
  }

  return candidates
    .map((item) => normalizeTqmsVehicleType(item))
    .filter((item): item is TqmsVehicleTypeOption => Boolean(item));
}

export async function fetchTqmsVehicleTypes(): Promise<TqmsVehicleTypeOption[]> {
  const payload = await apiClient.get<unknown>(endpoints.tqms.vehicleTypes);
  return normalizeTqmsVehicleTypeList(payload);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function tryParseJsonPayload(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

function scoreSyncSummaryCandidate(payload: unknown): number {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return 0;
  const record = payload as Record<string, unknown>;
  let score = 1;
  const keys = Object.keys(record).map((key) => key.toLowerCase().replace(/[^a-z0-9]/gu, ''));
  if (keys.some((k) => ['status', 'syncstatus'].includes(k))) score += 4;
  if (keys.some((k) => ['foundcount', 'totalfound', 'found', 'totalrecords'].includes(k))) score += 3;
  if (keys.some((k) => ['syncedcount', 'totalsynced', 'synced', 'successcount'].includes(k))) score += 3;
  if (keys.some((k) => ['skippedrecords', 'skippedvehicles', 'skippedcount', 'totalskipped'].includes(k))) score += 2;
  if (keys.some((k) => ['registryrows', 'documentrows', 'lastsuccessfulat', 'completedat'].includes(k))) score += 2;
  if (keys.some((k) => ['data', 'result', 'summary', 'syncresult'].includes(k))) score += 2;
  return score;
}

function pickBestSyncResult(events: readonly TqmsSyncStreamEvent[]): unknown {
  if (events.length === 0) return undefined;
  let best: unknown = events[events.length - 1]?.payload;
  let bestScore = scoreSyncSummaryCandidate(best);

  for (let index = events.length - 1; index >= 0; index -= 1) {
    const evt = events[index];
    const score = scoreSyncSummaryCandidate(evt.payload);
    const isTerminal = ['done', 'complete', 'completed', 'summary', 'end'].includes(evt.eventName);
    const weighted = score + (isTerminal ? 5 : 0);
    if (weighted > bestScore) {
      bestScore = weighted;
      best = evt.payload;
    }
  }

  return best;
}

export async function syncTqmsVehicleTypes(options?: TqmsSyncStreamOptions): Promise<unknown> {
  const batchSize = options?.batchSize ?? 100;
  const concurrency = options?.concurrency ?? 8;
  const path = endpoints.tqms.streamSync(batchSize, concurrency);
  const startedAt = typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
  const events: TqmsSyncStreamEvent[] = [];

  const emitEvent = (eventName: string, rawPayload: unknown) => {
    if (rawPayload === undefined) return;
    const normalizedName = eventName.trim().toLowerCase() || 'message';
    const event: TqmsSyncStreamEvent = {
      eventName: normalizedName,
      payload: rawPayload,
      receivedAt: new Date().toISOString(),
    };
    events.push(event);
    options?.onEvent?.(event);
  };

  try {
    options?.onTransportChange?.('stream');
    const intercepted = await runRequestInterceptors({
      path,
      url: `/backend-api/${path.replace(/^\/+/u, '')}`,
      init: {
        method: 'GET',
        signal: options?.signal,
        headers: {
          Accept: 'text/event-stream, application/x-ndjson, application/json',
        },
      },
    });

    const response = await authenticatedFetch(intercepted.url, intercepted.init);
    const durationMs = (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()) - startedAt;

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
      if (response.status === 404 || response.status === 405 || response.status === 501) {
        options?.onTransportChange?.('fallback');
        return await apiClient.get<unknown>(endpoints.tqms.syncVehicleTypes, {
          signal: options?.signal,
        });
      }
      const body = await response.text().catch(() => '');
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

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    const isStreamBody = Boolean(response.body)
      && (contentType.includes('text/event-stream')
        || contentType.includes('ndjson')
        || !contentType.includes('application/json'));

    if (!isStreamBody || !response.body) {
      const text = await response.text();
      if (!text.trim()) return undefined;
      const parsed = tryParseJsonPayload(text);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          emitEvent('message', item);
        }
        return pickBestSyncResult(events);
      }
      emitEvent('summary', parsed);
      return parsed;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = '';
    let rawText = '';
    let sawLineBreak = false;
    let currentEventName = 'message';
    let dataBuffer: string[] = [];

    const flushSseData = () => {
      if (dataBuffer.length === 0) return;
      const joined = dataBuffer.join('\n').trim();
      dataBuffer = [];
      if (!joined || joined === '[DONE]') {
        currentEventName = 'message';
        return;
      }
      emitEvent(currentEventName, tryParseJsonPayload(joined));
      currentEventName = 'message';
    };

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) {
        flushSseData();
        return;
      }
      if (line.startsWith(':')) return;
      if (line.startsWith('event:')) {
        currentEventName = line.slice(6).trim().toLowerCase() || 'message';
        return;
      }
      if (line.startsWith('id:') || line.startsWith('retry:')) return;
      if (line.startsWith('data:')) {
        dataBuffer.push(line.slice(5).trim());
        return;
      }
      // NDJSON or plain text line
      flushSseData();
      if (line === '[DONE]') return;
      const parsed = tryParseJsonPayload(line);
      emitEvent(
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? String((parsed as Record<string, unknown>).event ?? (parsed as Record<string, unknown>).type ?? 'message')
          : 'info',
        parsed,
      );
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        const tail = decoder.decode();
        rawText += tail;
        buffered += tail;
        if (buffered) {
          for (const line of buffered.split(/\r?\n/u)) {
            processLine(line);
          }
        }
        flushSseData();
        break;
      }
      const chunk = decoder.decode(value, { stream: true });
      rawText += chunk;
      buffered += chunk;
      if (buffered.includes('\n')) {
        sawLineBreak = true;
        const lines = buffered.split(/\r?\n/u);
        buffered = lines.pop() ?? '';
        for (const line of lines) {
          processLine(line);
        }
      }
    }

    if (events.length === 0 && !sawLineBreak && rawText.trim()) {
      const direct = tryParseJsonPayload(rawText);
      emitEvent('summary', direct);
      return direct;
    }

    return pickBestSyncResult(events);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    if (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501)) {
      options?.onTransportChange?.('fallback');
      return apiClient.get<unknown>(endpoints.tqms.syncVehicleTypes, {
        signal: options?.signal,
      });
    }
    if (!isNotFoundError(error)) {
      throw error;
    }
    options?.onTransportChange?.('fallback');
    return apiClient.get<unknown>(endpoints.tqms.syncVehicleTypes, {
      signal: options?.signal,
    });
  }
}
