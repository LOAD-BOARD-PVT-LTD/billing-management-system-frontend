import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';

export interface BackendMigrationRunResult {
  message: string;
  raw: Record<string, unknown>;
}

export async function runBackendMigrations(): Promise<BackendMigrationRunResult> {
  const payload = await apiClient.post<unknown>(endpoints.migrations.run, {});
  const record = asRecord(parseJsonIfString(payload)) ?? {};
  const data = asRecord(parseJsonIfString(record.data ?? record.Data)) ?? record;
  const messageCandidate = data.message ?? record.message ?? data.status ?? 'Database migrations completed.';
  const message = typeof messageCandidate === 'string' && messageCandidate.trim()
    ? messageCandidate.trim()
    : 'Database migrations completed.';
  return { message, raw: record };
}
