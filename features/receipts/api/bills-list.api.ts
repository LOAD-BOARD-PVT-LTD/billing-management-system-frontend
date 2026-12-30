import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import type { ReceiptRecord, ReceiptStatus } from '@/features/receipts/model/receipt';
import { apiClient } from '@/lib/api/client';
import { endpoints, type QueryParamsRecord } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface BillsListFilterOptions {
  fiscalYears: string[];
  branches: string[];
  users: string[];
  paymentMethods: string[];
}

export interface BillsListPage {
  rows: ReceiptRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages?: number;
  filterOptions: BillsListFilterOptions;
}

export interface BillsListQueryParams extends QueryParamsRecord {
  page?: number;
  pageSize?: number;
  fiscalYear?: string;
  branch?: string;
  user?: string;
  status?: string;
  paymentMethod?: string;
  billingType?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  sortBy?: string;
  sortDir?: string;
  includeFilterOptions?: boolean;
}

export function buildBillsListQueryParams(
  params: BillsListQueryParams = {},
): BillsListQueryParams {
  const normalized: BillsListQueryParams = {
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 50,
  };
  if (params.fiscalYear && params.fiscalYear !== 'all') {
    normalized.fiscalYear = params.fiscalYear;
  }
  if (params.branch && params.branch !== 'all') {
    normalized.branch = params.branch;
  }
  if (params.user && params.user !== 'all') {
    normalized.user = params.user;
  }
  if (params.status && params.status !== 'all') {
    normalized.status = params.status;
  }
  if (params.paymentMethod && params.paymentMethod !== 'all') {
    normalized.paymentMethod = params.paymentMethod;
  }
  if (params.billingType && params.billingType !== 'all') {
    normalized.billingType = params.billingType;
  }
  if (params.dateFrom) {
    normalized.dateFrom = params.dateFrom;
  }
  if (params.dateTo) {
    normalized.dateTo = params.dateTo;
  }
  if (params.search) {
    normalized.search = params.search;
  }
  if (params.sortBy && params.sortDir) {
    normalized.sortBy = params.sortBy;
    normalized.sortDir = params.sortDir;
  }
  if (params.includeFilterOptions === false) {
    normalized.includeFilterOptions = false;
  }
  return normalized;
}

function readText(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readNumber(record: JsonRecord | null, keys: readonly string[], fallback = 0): number {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value
      .map((entry) => (typeof entry === 'string' || typeof entry === 'number' ? String(entry).trim() : ''))
      .filter(Boolean),
  ));
}

function readOwnerNames(row: JsonRecord): string[] {
  const rawOwners = row.owners ?? row.ownerNames ?? row.vehicleOwners ?? row.secondaryOwners;
  if (!Array.isArray(rawOwners)) return [];
  const names = new Set<string>();
  for (const entry of rawOwners) {
    if (typeof entry === 'string' || typeof entry === 'number') {
      const value = String(entry).trim();
      if (value) names.add(value);
      continue;
    }
    const ownerRecord = asRecord(entry);
    if (!ownerRecord) continue;
    const name = readText(ownerRecord, ['ownerName', 'OwnerName', 'name', 'Name', 'fullName']);
    if (name) names.add(name);
  }
  return Array.from(names);
}

function normalizeStatus(raw: string): ReceiptStatus {
  const upper = raw.trim().toUpperCase();
  if (
    upper === 'CANCELLED'
    || upper === 'CANCELED'
    || upper === 'VOID'
    || upper === 'DELETED'
    || upper === 'AMENDED'
    || upper === 'ROLLED_BACK'
  ) {
    return 'CANCELLED';
  }
  if (upper === 'PENDING' || upper === 'UNPAID') return 'PENDING';
  return 'PAID';
}

function summaryRowToReceiptRecord(row: JsonRecord): ReceiptRecord | null {
  if ('inner_content' in row) {
    try {
      return parseBillResource(row);
    } catch {
      return null;
    }
  }

  const id = readText(row, ['id', 'billId', 'receiptId']);
  if (!id) return null;

  const billingTypeRaw = readText(row, ['billingType', 'billing_type'], 'MEMBERSHIP').toUpperCase();
  const billingType = billingTypeRaw === 'GENERAL' ? 'GENERAL' : 'MEMBERSHIP';
  const vehicleId = readText(row, ['vehicleId', 'vehicle_id']);
  const memberNumber = readText(row, ['memberNumber', 'member_number'], billingType === 'GENERAL' ? '' : vehicleId);
  const vehicleNumber = readText(row, ['vehicleNumber', 'vehicle_number']);
  const currentVehicleNumber = readText(row, ['currentVehicleNumber', 'current_vehicle_number']);
  const linkedVehicleNumbers = readStringArray(row.linkedVehicleNumbers ?? row.linked_vehicle_numbers);
  const vehicleUid = readText(row, ['vehicleUid', 'vehicle_uid']);
  const customerRecord = asRecord(parseJsonIfString(row.customer));
  const ownerRecord = asRecord(parseJsonIfString(row.owner));
  const customerName = readText(
    row,
    ['customerName', 'ownerName', 'dhaniName', 'vehicleOwnerName', 'customer_name', 'owner_name'],
  )
    || readText(customerRecord, ['name', 'fullName'])
    || readText(ownerRecord, ['name', 'Name', 'fullName'])
    || '—';
  const ownerNames = readOwnerNames(row);
  const operatorName = readText(row, ['operatorName', 'sanchalakName', 'operator_name']);
  const phone = readText(row, ['phone', 'customerPhone', 'customer_phone']);
  const fiscalYear = readText(row, ['fiscalYear', 'fiscal_year', 'fiscalYearName']);
  const branchName = readText(row, ['branchName', 'branch_name', 'branch']);
  const billingDate = readText(row, ['billingDate', 'paymentDate', 'billing_date']);
  const validUntil = readText(row, ['validUntil', 'periodEnd', 'period_end']);
  const paymentMethod = readText(row, ['paymentMethod', 'payment_method']);
  const totalAmount = readNumber(row, ['totalAmount', 'total', 'amount'], 0);
  const rawBranchCode = readText(row, ['branchCode', 'BranchCode']);
  const receiptNumber = readText(
    row,
    ['receiptNumber', 'receipt_number'],
    rawBranchCode ? `${rawBranchCode.replace(/\.+$/u, '')}.${id}` : id,
  );
  const finalDigits = readText(
    row,
    ['finalDigits', 'final_digits'],
    vehicleNumber.match(/[0-9०-९]+$/u)?.[0] ?? '',
  );
  const status = normalizeStatus(readText(row, ['status'], 'PAID'));
  const createdByRecord = asRecord(parseJsonIfString(row.createdBy ?? row.created_by));
  const creatorId = readText(createdByRecord, ['id', 'userId', 'user_id'])
    || readText(row, ['createdById', 'created_by_id', 'userId', 'user_id']);
  const creatorUsername = readText(createdByRecord, ['username', 'email'])
    || readText(row, ['createdByUsername', 'createdByEmail', 'created_by_username', 'created_by_email', 'userEmail', 'user_email', 'username', 'email']);
  const creatorName = readText(createdByRecord, ['name', 'displayName'])
    || readText(row, ['createdByName', 'created_by_name', 'userName', 'user_name']);
  const userName = creatorName || creatorUsername || '—';
  const printedCopyCount = readNumber(row, ['printedCopyCount', 'printed_copy_count'], 0);
  const repairActions = new Set(['CORRECTED', 'REPAIRED', 'REPAIR', 'REPAIR_INVOICE']);
  const rawAuditHistory = Array.isArray(row.auditHistory)
    ? row.auditHistory
    : Array.isArray(row.audit_history)
      ? row.audit_history
      : [];
  const lastAuditRepair = rawAuditHistory
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => (
      entry !== null && repairActions.has(readText(entry, ['action']).toUpperCase())
    ))
    .at(-1);
  const lastCorrectionRecord = asRecord(
    parseJsonIfString(
      row.lastCorrection
      ?? row.last_correction
      ?? row.lastRepair
      ?? row.last_repair,
    ),
  );
  const repairedReason = readText(lastAuditRepair ?? null, ['reason'])
    || readText(lastCorrectionRecord, ['reason'])
    || readText(row, ['repairReason', 'repair_reason']);
  const repairedAt = readText(lastAuditRepair ?? null, ['at'])
    || readText(lastCorrectionRecord, ['at', 'repairedAt', 'repaired_at'])
    || readText(row, ['repairedAt', 'repaired_at']);
  const isRepaired = Boolean(
    lastAuditRepair
    || lastCorrectionRecord
    || row.isRepaired === true
    || row.is_repaired === true
    || row.repaired === true
    || readText(row, ['archivedBillId', 'archived_bill_id'])
    || readNumber(row, ['repairCount', 'repair_count'], 0) > 0
    || repairedAt
    || repairedReason,
  );

  return {
    id,
    billingType,
    customerPhone: phone,
    customerPanNumber: readText(row, ['customerPanNumber', 'panNumber']),
    receiptNumber,
    memberNumber,
    fiscalYear,
    vehicleNumber,
    ...(currentVehicleNumber ? { currentVehicleNumber } : {}),
    ...(linkedVehicleNumbers.length > 0 ? { linkedVehicleNumbers } : {}),
    ...(vehicleUid ? { vehicleUid } : {}),
    finalDigits,
    customerName,
    ...(ownerNames.length > 0 ? { ownerNames } : {}),
    organizationName: readText(row, ['organizationName']),
    billingDate,
    paymentDate: billingDate,
    validUntil,
    paymentMethod,
    status,
    totalAmount,
    branchName,
    userName,
    printedCopyCount,
    ...(isRepaired ? {
      isRepaired: true,
      lastCorrection: { reason: repairedReason, at: repairedAt },
    } : {}),
    bill: {
      id,
      receiptNumber,
      createdAt: readText(row, ['createdAt', 'paidAt'], `${billingDate || '1970-01-01'}T00:00:00`),
      content: {
        billingType,
        vehicle: {
          id: vehicleId,
          vehicleNumber,
          ownerName: customerName,
          operatorName: operatorName || undefined,
          vehicleType: readText(row, ['vehicleType', 'vehicle_type']),
          phone,
          address: readText(row, ['address']),
          route: readText(row, ['route']) || undefined,
        },
        branch: {
          id: readText(row, ['branchId', 'branch_id']),
          name: branchName,
          BranchCode: readText(row, ['branchCode', 'BranchCode']),
          address: '',
          phone: '',
          contactPerson: '',
        },
        fiscalYear,
        fiscalYearName: fiscalYear,
        billingDate,
        periodStart: readText(row, ['periodStart', 'period_start'], billingDate),
        periodEnd: validUntil,
        billingMonths: readNumber(row, ['billingMonths', 'billing_months'], 0),
        items: [],
        subtotal: readNumber(row, ['subtotal'], totalAmount),
        discount: readNumber(row, ['discount'], 0),
        total: totalAmount,
        paymentMethod,
        note: readText(row, ['note']),
        ...(creatorId || creatorName || creatorUsername ? {
          createdBy: {
            id: creatorId,
            name: creatorName,
            username: creatorUsername,
          },
        } : {}),
      },
    },
  };
}

export function normalizeBillsListPayload(
  payload: unknown,
  params?: BillsListQueryParams,
): BillsListPage | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
  const rawRows = data.rows ?? data.items ?? root.rows ?? root.items;
  if (!Array.isArray(rawRows)) return null;

  const total = typeof data.total === 'number'
    ? data.total
    : typeof data.totalCount === 'number'
      ? data.totalCount
      : rawRows.length;
  const page = readNumber(data, ['page'], params?.page ?? 1);
  const pageSize = readNumber(data, ['pageSize', 'page_size'], params?.pageSize ?? 50);
  const rawTotalPages = readNumber(data, ['totalPages', 'total_pages'], 0);
  const filterOptionsRecord = asRecord(parseJsonIfString(data.filterOptions ?? data.filter_options));

  return {
    rows: rawRows
      .map((entry) => asRecord(entry))
      .filter((entry): entry is JsonRecord => entry !== null)
      .map(summaryRowToReceiptRecord)
      .filter((record): record is ReceiptRecord => record !== null),
    total,
    page,
    pageSize,
    ...(rawTotalPages > 0 ? { totalPages: rawTotalPages } : {}),
    filterOptions: {
      fiscalYears: readStringArray(filterOptionsRecord?.fiscalYears ?? filterOptionsRecord?.fiscal_years),
      branches: readStringArray(filterOptionsRecord?.branches),
      users: readStringArray(filterOptionsRecord?.users),
      paymentMethods: readStringArray(filterOptionsRecord?.paymentMethods ?? filterOptionsRecord?.payment_methods),
    },
  };
}

export async function fetchBillsList(
  params: BillsListQueryParams = {},
  signal?: AbortSignal,
): Promise<BillsListPage | null> {
  try {
    const payload = await apiClient.get<unknown>(endpoints.bills.list(params), { signal });
    return normalizeBillsListPayload(payload, params);
  } catch (error) {
    if (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return null;
    }
    if (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message)) {
      return null;
    }
    throw error;
  }
}

const EXPORT_BATCH_SIZE = 100;
const MAX_EXPORT_PAGES = 100;

export async function fetchAllBillsList(
  params: Omit<BillsListQueryParams, 'page' | 'pageSize' | 'includeFilterOptions'> = {},
  signal?: AbortSignal,
): Promise<ReceiptRecord[]> {
  const collected: ReceiptRecord[] = [];
  const seenIds = new Set<string>();

  for (let page = 1; page <= MAX_EXPORT_PAGES; page += 1) {
    const pageData = await fetchBillsList(
      {
        ...params,
        page,
        pageSize: EXPORT_BATCH_SIZE,
        includeFilterOptions: false,
      },
      signal,
    );
    if (!pageData || pageData.rows.length === 0) {
      break;
    }

    let added = 0;
    for (const row of pageData.rows) {
      const dedupeKey = row.id || row.receiptNumber;
      if (dedupeKey && seenIds.has(dedupeKey)) continue;
      if (dedupeKey) seenIds.add(dedupeKey);
      collected.push(row);
      added += 1;
    }

    const totalPages = pageData.totalPages && pageData.totalPages > 0
      ? pageData.totalPages
      : Math.max(1, Math.ceil(pageData.total / Math.max(1, pageData.pageSize)));

    if (
      collected.length >= pageData.total
      || page >= totalPages
      || added === 0
    ) {
      break;
    }
  }

  return collected;
}

export async function fetchBillResourceById(
  billId: string | number,
  signal?: AbortSignal,
): Promise<ReceiptRecord> {
  const payload = await apiClient.get<unknown>(endpoints.resources.bill.read(billId), { signal });
  return parseBillResource(payload);
}
