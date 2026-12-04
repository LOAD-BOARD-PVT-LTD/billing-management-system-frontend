import { createLogger } from '@/lib/observability/logger';

export interface ApiMetricEntry {
  path: string;
  method: string;
  status: number;
  durationMs: number;
  deduplicated: boolean;
  ok: boolean;
  timestamp: number;
}

export interface ApiMetricsSummary {
  totalRequests: number;
  errorCount: number;
  deduplicatedCount: number;
  averageDurationMs: number;
  slowRequestCount: number;
}

const MAX_METRICS = 200;
const SLOW_REQUEST_THRESHOLD_MS = 1500;
const metricsLogger = createLogger('api-metrics');
const metricEntries: ApiMetricEntry[] = [];

export function recordApiMetric(
  entry: Omit<ApiMetricEntry, 'timestamp'>,
): void {
  const normalizedDuration = Number.isFinite(entry.durationMs)
    ? Math.max(0, Math.round(entry.durationMs))
    : 0;

  if (metricEntries.length >= MAX_METRICS) {
    metricEntries.shift();
  }

  const record: ApiMetricEntry = {
    ...entry,
    durationMs: normalizedDuration,
    timestamp: Date.now(),
  };
  metricEntries.push(record);

  if (normalizedDuration >= SLOW_REQUEST_THRESHOLD_MS) {
    metricsLogger.warn('Slow API request detected', {
      path: entry.path,
      method: entry.method,
      status: entry.status,
      durationMs: normalizedDuration,
    });
  }
}

export function getApiMetrics(): readonly ApiMetricEntry[] {
  return [...metricEntries];
}

export function getApiMetricsSummary(): ApiMetricsSummary {
  const totalRequests = metricEntries.length;
  if (totalRequests === 0) {
    return {
      totalRequests: 0,
      errorCount: 0,
      deduplicatedCount: 0,
      averageDurationMs: 0,
      slowRequestCount: 0,
    };
  }

  let errorCount = 0;
  let deduplicatedCount = 0;
  let totalDuration = 0;
  let slowRequestCount = 0;

  for (const item of metricEntries) {
    if (!item.ok) errorCount += 1;
    if (item.deduplicated) deduplicatedCount += 1;
    if (item.durationMs >= SLOW_REQUEST_THRESHOLD_MS) slowRequestCount += 1;
    totalDuration += item.durationMs;
  }

  return {
    totalRequests,
    errorCount,
    deduplicatedCount,
    averageDurationMs: Math.round(totalDuration / totalRequests),
    slowRequestCount,
  };
}

export function clearApiMetrics(): void {
  metricEntries.length = 0;
}
