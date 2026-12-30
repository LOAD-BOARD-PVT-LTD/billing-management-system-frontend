import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/errors';
import { buildApiUrl } from '@/lib/api/request';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';

export type ServerReportExportFormat = 'xlsx' | 'csv' | 'pdf';

export interface ServerReportQueryParams {
  fiscalYear?: string;
  branch?: string;
  branches?: string[];
  vehicleType?: string;
  vehicleTypes?: string[];
  paymentMethod?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  page?: number;
  pageSize?: number;
  [key: string]: string | number | boolean | readonly string[] | undefined | null;
}

export interface ServerReportFilterOptionItem {
  value: string;
  label: string;
}

export interface ServerReportFilterOptions {
  fiscalYears: string[];
  branches: string[];
  users?: string[];
  vehicleTypes: string[];
  paymentMethods: string[];
  statuses: string[];
  feeHeads: string[];
  feeHeadOptions: ServerReportFilterOptionItem[];
  raw: JsonRecord;
}

export interface ServerReportPage<TRow = JsonRecord> {
  rows: TRow[];
  total: number;
  page: number;
  pageSize: number;
  summary: JsonRecord | null;
  columns: string[];
  raw?: JsonRecord | null;
}

export interface ServerMemberTransactionVehicleMatch {
  vehicleId: string;
  vehicleNumber: string;
  ownerName: string;
  operatorName: string;
  branch: string;
  vehicleType: string;
  phone: string;
  status: string;
  raw: JsonRecord;
}

export interface ServerReportExportResult {
  blob: Blob;
  filename: string | null;
  contentType: string;
}

function readStringList(record: JsonRecord | null, keys: readonly string[]): string[] {
  if (!record) return [];
  for (const key of keys) {
    const candidate = record[key];
    if (!Array.isArray(candidate)) continue;
    return Array.from(new Set(
      candidate
        .map((entry) => {
          if (typeof entry === 'string') return entry.trim();
          const nested = asRecord(entry);
          const label = nested?.name ?? nested?.label ?? nested?.code ?? nested?.value ?? nested?.id;
          return typeof label === 'string' || typeof label === 'number' ? String(label).trim() : '';
        })
        .filter(Boolean),
    ));
  }
  return [];
}

function readNumber(record: JsonRecord | null, keys: readonly string[], fallback: number): number {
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

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readOptionList(record: JsonRecord | null, keys: readonly string[]): ServerReportFilterOptionItem[] {
  if (!record) return [];
  for (const key of keys) {
    const candidate = record[key];
    if (!Array.isArray(candidate)) continue;
    const byValue = new Map<string, ServerReportFilterOptionItem>();
    for (const entry of candidate) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed && !byValue.has(trimmed)) {
          byValue.set(trimmed, { value: trimmed, label: trimmed });
        }
        continue;
      }
      const nested = asRecord(entry);
      if (!nested) continue;
      const rawValue = nested.value ?? nested.id ?? nested.code ?? nested.name ?? nested.label ?? nested.title;
      const rawLabel = nested.label ?? nested.name ?? nested.title ?? nested.value ?? nested.code ?? nested.id;
      const value = typeof rawValue === 'string' || typeof rawValue === 'number' ? String(rawValue).trim() : '';
      const label = typeof rawLabel === 'string' || typeof rawLabel === 'number' ? String(rawLabel).trim() : value;
      if (value && !byValue.has(value)) {
        byValue.set(value, { value, label: label || value });
      }
    }
    return Array.from(byValue.values());
  }
  return [];
}

function normalizeFilterOptions(payload: unknown): ServerReportFilterOptions {
  const parsed = asRecord(parseJsonIfString(payload)) ?? {};
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;
  const feeHeadOptions = readOptionList(data, ['feeHeads', 'fee_heads']);

  return {
    fiscalYears: readStringList(data, ['fiscalYears', 'fiscal_years']),
    branches: readStringList(data, ['branches', 'sanghBranches', 'sangh_branches']),
    users: readStringList(data, ['users', 'userNames', 'collectedBy']),
    vehicleTypes: readStringList(data, ['vehicleTypes', 'vehicle_types', 'vehicleCategories', 'vehicle_categories']),
    paymentMethods: readStringList(data, ['paymentMethods', 'payment_methods']),
    statuses: readStringList(data, ['statuses']),
    feeHeads: readStringList(data, ['feeHeads', 'fee_heads']),
    feeHeadOptions,
    raw: data,
  };
}

export function normalizeServerReportPage<TRow = JsonRecord>(
  payload: unknown,
  params?: ServerReportQueryParams,
): ServerReportPage<TRow> {
  const parsed = parseJsonIfString(payload);
  const root = asRecord(parsed);
  const data = asRecord(parseJsonIfString(root?.data ?? root?.Data)) ?? root;
  const pagination = asRecord(data?.pagination ?? root?.pagination ?? data?.meta ?? root?.meta);

  const rowCandidate = data?.rows
    ?? data?.items
    ?? data?.records
    ?? data?.transactions
    ?? data?.entries
    ?? root?.rows
    ?? root?.items
    ?? data?.data
    ?? parsed;

  const rows = unwrapResourceRows(Array.isArray(rowCandidate) ? rowCandidate : parsed) as TRow[];
  const page = readNumber(data, ['page'], readNumber(pagination, ['page'], params?.page ?? 1));
  const pageSize = readNumber(data, ['pageSize', 'page_size', 'limit'], readNumber(pagination, ['pageSize', 'page_size', 'limit'], params?.pageSize ?? 50));
  const summary = asRecord(data?.summary ?? data?.totals ?? root?.summary ?? root?.totals);
  const summaryTotal = readNumber(summary, ['totalTransactions', 'totalBills', 'total', 'totalCount'], rows.length);
  const total = readNumber(
    data,
    ['total', 'total_count', 'totalCount'],
    readNumber(pagination, ['total', 'total_count', 'totalCount'], summaryTotal),
  );
  const columns = readStringList(data, ['columns', 'feeHeadColumns', 'fee_head_columns']);

  return { rows, total, page, pageSize, summary, columns, raw: data ?? root ?? null };
}

function normalizeVehicleMatches(payload: unknown): ServerMemberTransactionVehicleMatch[] {
  const parsed = parseJsonIfString(payload);
  const root = asRecord(parsed);
  const data = asRecord(parseJsonIfString(root?.data ?? root?.Data));
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data?.vehicles)
        ? data.vehicles
        : Array.isArray(root?.vehicles)
          ? root.vehicles
          : Array.isArray(root?.data)
            ? root.data
            : Array.isArray(root?.Data)
              ? root.Data
              : unwrapResourceRows(parsed);

  return list
    .map((entry) => asRecord(parseJsonIfString(entry)))
    .filter((record): record is JsonRecord => record !== null)
    .map((record) => ({
      vehicleId: readString(record, ['vehicleId', 'vehicle_id', 'VehicleId', 'id']),
      vehicleNumber: readString(record, ['vehicleNumber', 'vehicle_number', 'VehicleNumber']),
      ownerName: readString(record, ['ownerName', 'owner_name', 'customerName', 'customer_name', 'vehicleOwnerName']),
      operatorName: readString(record, ['operatorName', 'operator_name']),
      branch: readString(record, ['branch', 'sanghBranch', 'sangh_branch', 'branchName', 'branch_name']),
      vehicleType: readString(record, ['vehicleType', 'vehicle_type', 'VehicleType']),
      phone: readString(record, ['phone', 'customerPhone', 'customer_phone']),
      status: readString(record, ['status'], 'ACTIVE'),
      raw: record,
    }));
}

function extractFilenameFromDisposition(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const utf8Match = headerValue.match(/filename\*=UTF-8''([^;]+)/iu);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const quotedMatch = headerValue.match(/filename="?([^";]+)"?/iu);
  return quotedMatch?.[1]?.trim() || null;
}

export async function fetchReportFilterOptions(
  signal?: AbortSignal,
  options?: { reportType?: string; fiscalYear?: string; branch?: string },
): Promise<ServerReportFilterOptions> {
  const query = new URLSearchParams();
  const reportType = options?.reportType?.trim();
  const fiscalYear = options?.fiscalYear?.trim();
  const branch = options?.branch?.trim();
  if (reportType) query.set('reportType', reportType);
  if (fiscalYear) query.set('fiscalYear', fiscalYear);
  if (branch && branch !== 'all') query.set('branch', branch);
  const qs = query.toString();
  const path = qs ? `${endpoints.reports.filterOptions}?${qs}` : endpoints.reports.filterOptions;
  const payload = await apiClient.get<unknown>(path, { signal });
  return normalizeFilterOptions(payload);
}

export async function fetchServerIncomeReport(
  params?: ServerReportQueryParams,
  signal?: AbortSignal,
): Promise<ServerReportPage> {
  const payload = await apiClient.get<unknown>(endpoints.reports.income(params), { signal });
  return normalizeServerReportPage(payload, params);
}

export async function fetchServerFeeHeadReport(
  params?: ServerReportQueryParams,
  signal?: AbortSignal,
): Promise<ServerReportPage> {
  const payload = await apiClient.get<unknown>(endpoints.reports.feeHeadWise(params), { signal });
  return normalizeServerReportPage(payload, params);
}

export async function fetchServerVehicleCategoryReport(
  params?: ServerReportQueryParams,
  signal?: AbortSignal,
): Promise<ServerReportPage> {
  const payload = await apiClient.get<unknown>(endpoints.reports.vehicleCategory(params), { signal });
  return normalizeServerReportPage(payload, params);
}

export function extractServerReportRowId(row: unknown): string | null {
  const record = asRecord(row);
  if (!record) return null;
  for (const key of ['id', 'receiptId', 'receipt_id', 'billId', 'bill_id']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

export function normalizeMahasangPostBody(params?: ServerReportQueryParams): Record<string, unknown> {
  if (!params) return {};
  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'branches') {
      if (value === undefined || value === null) continue;
      const normalized = Array.isArray(value)
        ? value.map((entry) => String(entry).trim()).filter(Boolean)
        : typeof value === 'string'
          ? value.split(',').map((entry) => entry.trim()).filter(Boolean)
          : [];
      if (normalized.length > 0) {
        body.branches = normalized;
      }
      continue;
    }
    if (key === 'vehicleTypes') {
      if (value === undefined || value === null) continue;
      const normalized = Array.isArray(value)
        ? value.map((entry) => String(entry).trim()).filter(Boolean)
        : typeof value === 'string'
          ? value.split(',').map((entry) => entry.trim()).filter(Boolean)
          : [];
      // Always send vehicleTypes (including []) when provided so backend does not re-apply tenant defaults.
      body.vehicleTypes = normalized;
      continue;
    }
    if (key === 'fiscalYear') {
      if (typeof value === 'string' && value.trim()) {
        body.fiscalYear = value.trim();
      }
      continue;
    }
    if (value !== undefined && value !== null && value !== '') {
      body[key] = value;
    }
  }
  return body;
}

export async function fetchServerMahasangReport(
  params?: ServerReportQueryParams,
  signal?: AbortSignal,
): Promise<ServerReportPage> {
  const payload = await apiClient.post<unknown>(
    endpoints.reports.mahasang(),
    normalizeMahasangPostBody(params),
    { signal },
  );
  return normalizeServerReportPage(payload, params);
}

export async function fetchServerMahasangReportGet(
  params?: ServerReportQueryParams,
  signal?: AbortSignal,
): Promise<ServerReportPage> {
  const basePath = endpoints.reports.mahasang(params);
  const needsEmptyVehicleTypes = Array.isArray(params?.vehicleTypes) && params.vehicleTypes.length === 0;
  const path = needsEmptyVehicleTypes
    ? `${basePath}${basePath.includes('?') ? '&' : '?'}vehicleTypes=`
    : basePath;
  const payload = await apiClient.get<unknown>(path, { signal });
  return normalizeServerReportPage(payload, params);
}

export async function fetchAllServerReportRows(
  fetchPage: (params?: ServerReportQueryParams, signal?: AbortSignal) => Promise<ServerReportPage>,
  params: ServerReportQueryParams = {},
  signal?: AbortSignal,
): Promise<unknown[]> {
  const pageSize = params.pageSize ?? 200;
  const maxPages = 100;
  const rows: unknown[] = [];
  const seenRowIds = new Set<string>();
  let page = 1;

  while (page <= maxPages) {
    const result = await fetchPage({ ...params, page, pageSize }, signal);
    if (result.rows.length === 0) break;
    if (page > 1 && result.page < page) break;

    let addedCount = 0;
    for (const row of result.rows) {
      const rowId = extractServerReportRowId(row);
      if (rowId !== null) {
        if (seenRowIds.has(rowId)) continue;
        seenRowIds.add(rowId);
      }
      rows.push(row);
      addedCount += 1;
    }

    if (page > 1 && addedCount === 0) break;
    if (rows.length >= result.total) break;
    page += 1;
  }

  return rows;
}

export async function searchMemberTransactionVehicles(
  query: string,
  signal?: AbortSignal,
): Promise<ServerMemberTransactionVehicleMatch[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const payload = await apiClient.get<unknown>(endpoints.reports.memberTransactionsSearch(trimmed), { signal });
  return normalizeVehicleMatches(payload);
}

export async function fetchServerMemberTransactions(
  vehicleNumber: string,
  params?: ServerReportQueryParams,
  signal?: AbortSignal,
): Promise<ServerReportPage> {
  const trimmed = vehicleNumber.trim();
  if (!trimmed) {
    return normalizeServerReportPage({ rows: [] }, params);
  }
  const payload = await apiClient.get<unknown>(endpoints.reports.memberTransactions(trimmed, params), { signal });
  return normalizeServerReportPage(payload, params);
}

export async function downloadServerReportExport(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal } = {},
): Promise<ServerReportExportResult> {
  const method = options.method ?? 'GET';
  const response = await authenticatedFetch(buildApiUrl(path), {
    method,
    signal: options.signal,
    headers: method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new ApiError(
      `Request failed (${response.status})${text ? `: ${text.slice(0, 300)}` : ''}`,
      response.status,
      text || undefined,
    );
  }

  const blob = await response.blob();
  return {
    blob,
    filename: extractFilenameFromDisposition(response.headers.get('content-disposition')),
    contentType: response.headers.get('content-type') || blob.type || 'application/octet-stream',
  };
}

export function exportServerIncomeReport(
  params: ServerReportQueryParams = {},
  format: ServerReportExportFormat = 'xlsx',
  signal?: AbortSignal,
): Promise<ServerReportExportResult> {
  return downloadServerReportExport(endpoints.reports.incomeExport({ ...params, format }), { signal });
}

export function exportServerFeeHeadReport(
  params: ServerReportQueryParams = {},
  format: ServerReportExportFormat = 'csv',
  signal?: AbortSignal,
): Promise<ServerReportExportResult> {
  return downloadServerReportExport(endpoints.reports.feeHeadWiseExport({ ...params, format }), { signal });
}

export function exportServerVehicleCategoryReport(
  params: ServerReportQueryParams = {},
  format: ServerReportExportFormat = 'xlsx',
  signal?: AbortSignal,
): Promise<ServerReportExportResult> {
  return downloadServerReportExport(endpoints.reports.vehicleCategoryExport({ ...params, format }), { signal });
}

export function exportServerMahasangReport(
  params: ServerReportQueryParams = {},
  format: ServerReportExportFormat = 'xlsx',
  signal?: AbortSignal,
): Promise<ServerReportExportResult> {
  return downloadServerReportExport(endpoints.reports.mahasangExport, {
    method: 'POST',
    body: { filters: normalizeMahasangPostBody(params), format },
    signal,
  });
}

export function exportServerMemberTransactions(
  vehicleNumber: string,
  params: ServerReportQueryParams = {},
  format: ServerReportExportFormat = 'csv',
  signal?: AbortSignal,
): Promise<ServerReportExportResult> {
  return downloadServerReportExport(
    endpoints.reports.memberTransactionsExport(vehicleNumber.trim(), { ...params, format }),
    { signal },
  );
}
