import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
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
  receiptNumber?: string;
  action: string;
  actorName: string;
  remarks: string;
  timestamp: string;
  previousTotal?: number;
  newTotal?: number;
  archivedBillId?: string;
  rolledBack?: boolean;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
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

function readOptionalBoolean(record: JsonRecord | null, keys: readonly string[]): boolean | undefined {
  if (!record) return undefined;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return undefined;
}

function extractBillLogRows(payload: unknown): unknown[] {
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) {
    return unwrapResourceRows(parsed);
  }
  const root = asRecord(parsed);
  if (!root) return [];

  const data = asRecord(parseJsonIfString(root.data ?? root.Data));
  const candidates = [
    root.logs,
    root.items,
    data?.logs,
    data?.items,
    data?.entries,
    root.entries,
    root.data,
    root.Data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return unwrapResourceRows(candidate);
    }
  }
  return unwrapResourceRows(parsed);
}

export function normalizeBillLogEntry(input: unknown, index = 0): BillLogEntry {
  const record = asRecord(parseJsonIfString(input)) ?? {};
  const inner = asRecord(parseJsonIfString(record.inner_content ?? record.innerContent));
  const source = inner ?? record;

  const beforeSnapshot = (
    source.beforeSnapshot
    ?? source.before_snapshot
    ?? source.before
    ?? source.beforeState
    ?? source.before_state
    ?? source.previous
    ?? record.beforeSnapshot
    ?? record.before_snapshot
  );
  const afterSnapshot = (
    source.afterSnapshot
    ?? source.after_snapshot
    ?? source.after
    ?? source.afterState
    ?? source.after_state
    ?? source.next
    ?? record.afterSnapshot
    ?? record.after_snapshot
  );

  const beforeObj = asRecord(parseJsonIfString(beforeSnapshot));
  const afterObj = asRecord(parseJsonIfString(afterSnapshot));

  const receiptNumber = (
    readString(source, ['receiptNumber', 'receipt_number', 'billNumber', 'bill_number'])
    || readString(record, ['receiptNumber', 'receipt_number', 'billNumber', 'bill_number'])
    || readString(afterObj, ['receiptNumber', 'receipt_number'])
    || readString(beforeObj, ['receiptNumber', 'receipt_number'])
  );
  const archivedBillId = (
    readString(source, ['archivedBillId', 'archived_bill_id'])
    || readString(record, ['archivedBillId', 'archived_bill_id'])
  );
  const action = (
    readString(source, ['action', 'event', 'operation'])
    || readString(record, ['action', 'event', 'operation'])
    || 'LOG'
  ).toUpperCase();
  const rolledBack = (
    readOptionalBoolean(source, ['rolledBack', 'rolled_back'])
    ?? readOptionalBoolean(record, ['rolledBack', 'rolled_back'])
    ?? (action === 'ROLLBACK' ? true : undefined)
  );

  return {
    id: readString(record, ['id', 'log_id', 'logId']) || readString(source, ['id', 'log_id', 'logId']) || `bill-log-${index + 1}`,
    billId: (
      readString(source, ['bill_id', 'billId', 'resource_id', 'resourceId'])
      || readString(record, ['bill_id', 'billId', 'resource_id', 'resourceId'])
    ),
    ...(receiptNumber ? { receiptNumber } : {}),
    action,
    actorName: (
      readString(source, ['actor_name', 'actorName', 'performed_by', 'user_name', 'userName'])
      || readString(record, ['actor_name', 'actorName', 'performed_by', 'user_name', 'userName'], 'System')
    ),
    remarks: (
      readString(source, ['remarks', 'reason', 'message', 'description'])
      || readString(record, ['remarks', 'reason', 'message', 'description'])
    ),
    timestamp: (
      readString(source, ['created_at', 'createdAt', 'timestamp'])
      || readString(record, ['created_at', 'createdAt', 'timestamp'])
    ),
    previousTotal: readNumber(source, ['previous_total', 'previousTotal']) ?? readNumber(record, ['previous_total', 'previousTotal']),
    newTotal: readNumber(source, ['new_total', 'newTotal', 'total']) ?? readNumber(record, ['new_total', 'newTotal', 'total']),
    ...(archivedBillId ? { archivedBillId } : {}),
    ...(rolledBack !== undefined ? { rolledBack } : {}),
    ...(beforeSnapshot !== undefined ? { beforeSnapshot } : {}),
    ...(afterSnapshot !== undefined ? { afterSnapshot } : {}),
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
  const trimmedReason = reason?.trim();
  return apiClient.post<T>(
    endpoints.bills.rollback(billId),
    trimmedReason ? { reason: trimmedReason } : {},
  );
}

export async function fetchBillLogs(
  billId?: string | number,
  signal?: AbortSignal,
): Promise<BillLogEntry[]> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.bills.logs(billId), { signal });
    return extractBillLogRows(payload).map((row, index) => normalizeBillLogEntry(row, index));
  } catch (error) {
    if (isNotFoundError(error)) {
      return [];
    }
    throw error;
  }
}
