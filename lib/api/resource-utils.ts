import { isNotFoundError } from '@/lib/api/errors';

export type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

export function parseJsonIfString(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return value;
  }
}

export function unwrapResourceRows(payload: unknown): JsonRecord[] {
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => asRecord(parseJsonIfString(item)))
      .filter((item): item is JsonRecord => item !== null);
  }
  const record = asRecord(parsed);
  if (!record) return [];
  const data = record.data ?? record.Data ?? record.resources ?? record.items;
  if (Array.isArray(data)) {
    return data
      .map((item) => asRecord(parseJsonIfString(item)))
      .filter((item): item is JsonRecord => item !== null);
  }
  if ('id' in record || 'inner_content' in record || 'innerContent' in record) {
    return [record];
  }
  return [];
}

export function getResourceId(record: JsonRecord): string | null {
  const id = record.id ?? record.resource_id ?? record.resourceId;
  if (typeof id === 'string' && id.trim()) return id.trim();
  if (typeof id === 'number' && Number.isFinite(id)) return String(id);
  return null;
}

export function isMissingResourceError(error: unknown): boolean {
  return isNotFoundError(error);
}
