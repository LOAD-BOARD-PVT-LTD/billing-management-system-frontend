import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';

export interface BillV1LineItemInput {
  feeHeadId: string | number;
  title: string;
  amount: number;
  billingEntityId?: string | number;
  ruleId?: string | number;
}

export interface CreateBillV1Payload {
  vehicleId?: string | number;
  vehicleNumber?: string;
  fiscalYear: string;
  sanghBranch?: string;
  total: number;
  items: BillV1LineItemInput[];
  [key: string]: unknown;
}

export interface ModifyBillV1Payload {
  total?: number;
  remarks?: string;
  items?: BillV1LineItemInput[];
  [key: string]: unknown;
}

export interface RepairBillV1ItemInput {
  title: string;
  amount: number;
  feeHeadId?: string;
  billingEntityId?: string;
  billingEntity?: string;
  ruleId?: string | null;
  billingMonths?: number;
  frequency?: 'ONE_TIME' | 'PERIODIC';
  period?: 'FISCAL_YEAR' | 'MONTH' | null;
  validity?: 'SAME_DAY' | 'END_OF_MONTH' | 'END_OF_FISCAL_YEAR';
  validUntil?: string;
  periodId?: string;
  billingPeriodType?: string;
  fiscalYear?: string;
  remarks?: string;
  note?: string;
}

export interface RepairBillV1Payload {
  paymentMethod?: string;
  billingDate?: string;
  periodEnd?: string;
  items?: RepairBillV1ItemInput[];
  note?: string;
  reason: string;
}

export interface RepairBillV1Response {
  success: boolean;
  billId: string | number;
  archivedBillId?: string | number | null;
  changedFields: string[];
  bill?: unknown;
  archivedBill?: unknown;
}

export interface BillLogEntry {
  id: string;
  billId: string;
  action: string;
  actorName: string;
  remarks: string;
  timestamp: string;
  previousTotal?: number;
  newTotal?: number;
  raw: JsonRecord;
}

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readNumber(record: JsonRecord | null, keys: readonly string[]): number | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

export function normalizeBillLogEntry(input: unknown, index = 0): BillLogEntry {
  const record = asRecord(parseJsonIfString(input)) ?? {};
  return {
    id: readString(record, ['id', 'log_id', 'logId']) || `bill-log-${index + 1}`,
    billId: readString(record, ['bill_id', 'billId', 'resource_id', 'resourceId']),
    action: (readString(record, ['action', 'event', 'operation']) || 'LOG').toUpperCase(),
    actorName: readString(record, ['actor_name', 'actorName', 'performed_by', 'user_name', 'userName'], 'System'),
    remarks: readString(record, ['remarks', 'reason', 'message', 'description']),
    timestamp: readString(record, ['created_at', 'createdAt', 'timestamp']),
    previousTotal: readNumber(record, ['previous_total', 'previousTotal']),
    newTotal: readNumber(record, ['new_total', 'newTotal', 'total']),
    raw: record,
  };
}

export function createBillV1<T = unknown>(payload: CreateBillV1Payload): Promise<T> {
  return apiClient.post<T>(endpoints.bills.create, payload);
}

export function modifyBillV1<T = unknown>(
  billId: string | number,
  payload: ModifyBillV1Payload,
): Promise<T> {
  return apiClient.put<T>(endpoints.bills.modify(billId), payload);
}

export function repairBillV1(
  billId: string | number,
  payload: RepairBillV1Payload,
): Promise<RepairBillV1Response> {
  return apiClient.put<RepairBillV1Response>(endpoints.bills.repair(billId), payload);
}

export function deleteBillV1<T = unknown>(billId: string | number): Promise<T> {
  return apiClient.delete<T>(endpoints.bills.delete(billId));
}

export function rollbackBillV1<T = unknown>(
  billId: string | number,
  reason?: string,
): Promise<T> {
  return apiClient.post<T>(
    endpoints.bills.rollback(billId),
    reason ? { reason } : {},
  );
}

export async function fetchBillLogs(
  billId?: string | number,
  signal?: AbortSignal,
): Promise<BillLogEntry[]> {
  const payload = await apiClient.get<unknown>(endpoints.bills.logs(billId), { signal });
  return unwrapResourceRows(payload).map((row, index) => normalizeBillLogEntry(row, index));
}
