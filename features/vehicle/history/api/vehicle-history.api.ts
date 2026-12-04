import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import type {
  RecordVehicleHistoryInput,
  VehicleHistoryEntry,
} from '@/features/vehicle/history/types/vehicle-history.types';

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

export function normalizeVehicleHistoryEntry(input: unknown, index = 0): VehicleHistoryEntry {
  const rawRecord = asRecord(parseJsonIfString(input)) ?? {};
  const content = asRecord(parseJsonIfString(rawRecord.inner_content ?? rawRecord.innerContent ?? rawRecord.content));

  return {
    id: readString(rawRecord, ['id', 'history_id', 'historyId'])
      || readString(content, ['id'])
      || `vehicle-history-${index + 1}`,
    vehicleId: readString(rawRecord, ['vehicle_id', 'vehicleId', 'VehicleId', 'currentVehicleId', 'newVehicleId'])
      || readString(content, ['vehicle_id', 'vehicleId', 'VehicleId', 'currentVehicleId', 'newVehicleId']),
    vehicleNumber: readString(rawRecord, ['vehicle_number', 'vehicleNumber', 'VehicleNumber', 'currentVehicleNumber', 'newVehicleNumber'])
      || readString(content, ['vehicle_number', 'vehicleNumber', 'VehicleNumber', 'currentVehicleNumber', 'newVehicleNumber']),
    previousVehicleNumber: readString(rawRecord, ['previous_vehicle_number', 'previousVehicleNumber'])
      || readString(content, ['previous_vehicle_number', 'previousVehicleNumber']),
    event: (
      readString(rawRecord, ['event', 'event_type', 'eventType', 'action', 'changeType', 'change_type'])
      || readString(content, ['event', 'event_type', 'action', 'changeType', 'change_type'])
      || 'EVENT'
    ).toUpperCase(),
    actorName: readString(rawRecord, ['actor_name', 'actorName', 'performed_by', 'performedBy', 'changedBy', 'changed_by'])
      || readString(content, ['actor_name', 'performed_by', 'changedBy', 'changed_by'])
      || 'System',
    remarks: readString(rawRecord, ['remarks', 'reason', 'description', 'message'])
      || readString(content, ['remarks', 'reason', 'description']),
    timestamp: readString(rawRecord, ['created_at', 'createdAt', 'timestamp', 'occurred_at'])
      || readString(content, ['created_at', 'timestamp']),
    raw: rawRecord,
  };
}

export async function fetchVehicleHistoryList(signal?: AbortSignal): Promise<VehicleHistoryEntry[]> {
  const payload = await apiClient.get<unknown>(endpoints.vehicles.historyList, { signal });
  return unwrapResourceRows(payload).map((row, index) => normalizeVehicleHistoryEntry(row, index));
}

export async function fetchVehicleHistoryByIdentifier(
  identifier: string,
  signal?: AbortSignal,
): Promise<VehicleHistoryEntry[]> {
  const trimmed = identifier.trim();
  if (!trimmed) return [];
  const payload = await apiClient.get<unknown>(endpoints.vehicles.historyByIdentifier(trimmed), { signal });
  return unwrapResourceRows(payload).map((row, index) => normalizeVehicleHistoryEntry(row, index));
}

export function recordVehicleHistory<T = unknown>(input: RecordVehicleHistoryInput): Promise<T> {
  return apiClient.post<T>(endpoints.vehicles.historyRecord, input);
}
