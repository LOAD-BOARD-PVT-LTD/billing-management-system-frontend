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

function normalizeStatus(raw: string): ReceiptStatus {
  const upper = raw.trim().toUpperCase();
  if (upper === 'CANCELLED' || upper === 'CANCELED') return 'CANCELLED';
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
  const customerName = readText(row, ['customerName', 'ownerName', 'customer_name'], '—');
  const operatorName = readText(row, ['operatorName', 'operator_name']);
  const phone = readText(row, ['phone', 'customerPhone', 'customer_phone']);
  const fiscalYear = readText(row, ['fiscalYear', 'fiscal_year', 'fiscalYearName']);
  const branchName = readText(row, ['branchName', 'branch_name', 'branch']);
  const billingDate = readText(row, ['billingDate', 'paymentDate', 'billing_date']);
  const validUntil = readText(row, ['validUntil', 'periodEnd', 'period_end']);
  const paymentMethod = readText(row, ['paymentMethod', 'payment_method']);
  const totalAmount = readNumber(row, ['totalAmount', 'total', 'amount'], 0);
  const receiptNumber = readText(row, ['receiptNumber', 'receipt_number'], id);
  const finalDigits = readText(
    row,
    ['finalDigits', 'final_digits'],
    vehicleNumber.match(/[0-9०-९]+$/u)?.[0] ?? '',
  );
  const status = normalizeStatus(readText(row, ['status'], 'PAID'));
  const userName = readText(row, ['userName', 'createdByName', 'user_name'], '—');
  const printedCopyCount = readNumber(row, ['printedCopyCount', 'printed_copy_count'], 0);

  return {
    id,
    billingType,
    customerPhone: phone,
    customerPanNumber: readText(row, ['customerPanNumber', 'panNumber']),
    receiptNumber,
    memberNumber,
    fiscalYear,
    vehicleNumber,
    finalDigits,
    customerName,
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

export async function fetchBillResourceById(
  billId: string | number,
  signal?: AbortSignal,
): Promise<ReceiptRecord> {
  const payload = await apiClient.get<unknown>(endpoints.resources.bill.read(billId), { signal });
  return parseBillResource(payload);
}
