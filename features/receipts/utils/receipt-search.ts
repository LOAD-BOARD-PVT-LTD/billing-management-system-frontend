import { canonicalizeFiscalYearLabel } from '@/features/billing-rules/api/billingRuleResource';
import type { UserRecord } from '@/features/administration/users/types/user.types';
import type { ReceiptFilters, ReceiptRecord, ReceiptStatus } from '@/features/receipts/model/receipt';
import { formatReceiptDate } from '@/features/receipts/utils/receipt-date';
import {
  matchesReceiptBranchFilter,
  matchesReceiptUserFilter,
} from '@/features/receipts/utils/receipt-filter-options';
import { formatReceiptNumberWithFiscalYear, getReceiptBillIdSortValue } from '@/lib/receipts/receipt-number-display';
import { formatCurrency, toEnglishDigits } from '@/utils/numbers';

export interface ReceiptSearchFieldForms {
  norm: string;
  spaced: string;
  compact: string;
}

export interface ReceiptSearchIndex {
  fields: ReceiptSearchFieldForms[];
}

const ZERO_WIDTH_CHARS_RE = /[\u200B-\u200D\uFEFF]/gu;
const NON_WORD_KEEP_MARKS_RE = /[^\p{L}\p{M}\p{N}]+/gu;
const UI_PREFIX_LABELS_RE = /(?:धनीको\s*नाम|सवारी\s*धनी|संचालकको\s*नाम|संचालक|सदस्यको\s*नाम|रुट)\s*[:：]\s*/gu;

const STATUS_SEARCH_LABELS: Record<ReceiptStatus, string> = {
  PAID: 'भुक्तानी',
  CANCELLED: 'रद्द',
  PENDING: 'बाँकी',
};

export function normalizeReceiptSearchText(value: string): string {
  return toEnglishDigits(value)
    .normalize('NFKC')
    .replace(ZERO_WIDTH_CHARS_RE, '')
    .toLocaleLowerCase()
    .replace(/\s+/gu, ' ')
    .trim();
}

export function stripReceiptSearchLabels(query: string): string {
  return query.replace(UI_PREFIX_LABELS_RE, ' ');
}

export function hasEffectiveReceiptSearchQuery(query: string): boolean {
  return toCompactSearchForm(normalizeReceiptSearchText(stripReceiptSearchLabels(query))).length > 0;
}

/**
 * Normalizes a user search query (strips UI owner labels, fiscal-year affixes, and Nepali digits)
 * before sending it to backend search APIs.
 */
export function normalizeReceiptApiSearchQuery(query: string): string {
  return toEnglishDigits(stripReceiptSearchLabels(query))
    .normalize('NFKC')
    .replace(ZERO_WIDTH_CHARS_RE, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^\d{4}\/\d{2,4}\s*[-–—]\s*(?=\S)/u, '')
    .replace(/\s*\(\s*\d{4}\/\d{2,4}\s*\)$/u, '')
    .trim();
}

function receiptTimestampSortValue(receipt: ReceiptRecord): number {
  const paidAt = receipt.bill?.content?.paidAt ? Date.parse(receipt.bill.content.paidAt) : Number.NaN;
  if (!Number.isNaN(paidAt)) return paidAt;
  const createdAt = receipt.bill?.createdAt ? Date.parse(receipt.bill.createdAt) : Number.NaN;
  if (!Number.isNaN(createdAt)) return createdAt;
  return 0;
}

/**
 * Orders receipts so the most recently created bill always appears first.
 */
export function compareReceiptsLatestFirst(left: ReceiptRecord, right: ReceiptRecord): number {
  const leftTime = receiptTimestampSortValue(left);
  const rightTime = receiptTimestampSortValue(right);
  if (leftTime > 0 && rightTime > 0 && rightTime !== leftTime) {
    return rightTime - leftTime;
  }

  const leftId = getReceiptBillIdSortValue(left.bill?.id || left.id, left.receiptNumber);
  const rightId = getReceiptBillIdSortValue(right.bill?.id || right.id, right.receiptNumber);
  if (leftId !== null && rightId !== null && leftId !== rightId) {
    return rightId > leftId ? 1 : -1;
  }
  if (leftId !== null && rightId === null) return -1;
  if (rightId !== null && leftId === null) return 1;

  const dateDiff = (right.billingDate || '').localeCompare(left.billingDate || '');
  if (dateDiff !== 0) return dateDiff;

  return String(right.receiptNumber || '').localeCompare(String(left.receiptNumber || ''), 'ne');
}

export function toSpacedSearchForm(normalized: string): string {
  return normalized.replace(NON_WORD_KEEP_MARKS_RE, ' ').replace(/\s+/gu, ' ').trim();
}

export function toCompactSearchForm(normalized: string): string {
  return normalized.replace(NON_WORD_KEEP_MARKS_RE, '');
}

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function readStringValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function collectLegacyOwnerFields(resourceContent: unknown, push: (value: unknown) => void): void {
  const root = asPlainRecord(resourceContent);
  if (!root) return;

  const vehicle = asPlainRecord(root.vehicle);
  if (vehicle) {
    push(vehicle.ownerName);
    push(vehicle.operatorName);
    push(vehicle.VehicleOwnerName);
    push(vehicle.OperatorName);

    if (Array.isArray(vehicle.Owners)) {
      for (const owner of vehicle.Owners) {
        const entry = asPlainRecord(owner);
        if (!entry) continue;
        push(entry.OwnerName);
        push(entry.Name);
        push(entry.name);
      }
    }
  }

  const customer = asPlainRecord(root.customer);
  if (customer) {
    push(customer.name);
  }
}

export function extractReceiptSearchFields(receipt: ReceiptRecord): string[] {
  const seen = new Set<string>();
  const fields: string[] = [];

  const push = (raw: unknown) => {
    const text = readStringValue(raw);
    if (!text || text === '—' || seen.has(text)) return;
    seen.add(text);
    fields.push(text);
  };

  const vehicle = receipt.bill?.content?.vehicle;
  const customer = receipt.bill?.content?.customer;
  const branch = receipt.bill?.content?.branch;
  const createdBy = receipt.bill?.content?.createdBy;

  push(receipt.receiptNumber);
  push(receipt.id);
  if (receipt.receiptNumber) {
    push(formatReceiptNumberWithFiscalYear(receipt.receiptNumber, receipt.fiscalYear));
    if (receipt.fiscalYear) {
      push(`${receipt.fiscalYear}-${receipt.receiptNumber}`);
    }
    const dotIdx = receipt.receiptNumber.lastIndexOf('.');
    if (dotIdx !== -1 && dotIdx < receipt.receiptNumber.length - 1) {
      push(receipt.receiptNumber.slice(dotIdx + 1));
    }
  }

  push(receipt.vehicleNumber);
  push(receipt.currentVehicleNumber);
  if (receipt.currentVehicleNumber) {
    const currentTrailing = receipt.currentVehicleNumber.match(/[0-9०-९]+$/u)?.[0];
    if (currentTrailing) push(currentTrailing);
  }
  if (Array.isArray(receipt.linkedVehicleNumbers)) {
    for (const linkedPlate of receipt.linkedVehicleNumbers) {
      push(linkedPlate);
      const linkedTrailing = linkedPlate.match(/[0-9०-९]+$/u)?.[0];
      if (linkedTrailing) push(linkedTrailing);
    }
  }
  push(receipt.finalDigits);
  push(vehicle?.vehicleType);
  push(vehicle?.route);

  push(receipt.customerName);
  if (Array.isArray(receipt.ownerNames)) {
    for (const owner of receipt.ownerNames) {
      push(owner);
    }
  }
  push(vehicle?.ownerName);
  push(vehicle?.operatorName);
  push(customer?.name);
  collectLegacyOwnerFields(receipt.resourceContent, push);

  push(receipt.customerPhone);
  push(vehicle?.phone);
  push(vehicle?.smsPhone);
  push(customer?.phone);

  push(vehicle?.address);
  push(customer?.address);

  push(receipt.customerPanNumber);
  push(customer?.panNumber);
  push(receipt.organizationName);

  push(receipt.branchName);
  push(branch?.BranchCode);

  push(receipt.userName);
  push(createdBy?.name);
  push(createdBy?.username);

  push(receipt.paymentMethod);
  push(receipt.fiscalYear);
  push(receipt.bill?.content?.fiscalYearName);

  push(receipt.status);
  push(STATUS_SEARCH_LABELS[receipt.status]);

  push(receipt.billingType);
  push(receipt.billingType === 'GENERAL' ? 'सामान्य बिल' : 'सदस्यता बिल');

  push(receipt.billingDate);
  push(receipt.paymentDate);
  push(receipt.validUntil);
  if (receipt.billingDate) push(formatReceiptDate(receipt.billingDate));
  if (receipt.validUntil) push(formatReceiptDate(receipt.validUntil));

  if (typeof receipt.totalAmount === 'number' && Number.isFinite(receipt.totalAmount)) {
    push(String(receipt.totalAmount));
    push(formatCurrency(receipt.totalAmount, { useNepaliDigits: false }));
  }

  push(receipt.bill?.content?.note);

  if (Array.isArray(receipt.bill?.content?.items)) {
    for (const item of receipt.bill.content.items) {
      push(item.title);
      push(item.billingEntity);
    }
  }

  return fields;
}

export function buildReceiptSearchIndex(receipt: ReceiptRecord): ReceiptSearchIndex {
  const fields: ReceiptSearchFieldForms[] = [];
  for (const raw of extractReceiptSearchFields(receipt)) {
    const norm = normalizeReceiptSearchText(raw);
    if (!norm) continue;
    fields.push({
      norm,
      spaced: toSpacedSearchForm(norm),
      compact: toCompactSearchForm(norm),
    });
  }
  return { fields };
}

function fieldMatchesToken(
  field: ReceiptSearchFieldForms,
  tokenNorm: string,
  tokenSpaced: string,
  tokenCompact: string,
): boolean {
  if (field.norm.includes(tokenNorm)) return true;
  if (tokenSpaced && field.spaced.includes(tokenSpaced)) return true;
  if (tokenCompact && field.compact.includes(tokenCompact)) return true;
  return false;
}

export function matchesReceiptSearchIndex(index: ReceiptSearchIndex, query: string): boolean {
  if (!query.trim()) return true;
  const cleaned = normalizeReceiptSearchText(stripReceiptSearchLabels(query));
  if (!cleaned) return true;

  const fullSpaced = toSpacedSearchForm(cleaned);
  const fullCompact = toCompactSearchForm(cleaned);
  if (!fullCompact) return false;

  if (index.fields.some((field) => field.compact.includes(fullCompact))) {
    return true;
  }
  if (fullSpaced && index.fields.some((field) => field.spaced.includes(fullSpaced))) {
    return true;
  }

  const rawTokens = cleaned
    .split(/\s+/u)
    .map((token) => token.replace(/^[,;|]+|[,;|]+$/gu, ''))
    .filter(Boolean);

  if (!rawTokens.length) return false;

  const wordTokens = rawTokens.filter((token) => toCompactSearchForm(token).length > 0);
  const effectiveTokens = wordTokens.length > 0 ? wordTokens : rawTokens;

  return effectiveTokens.every((token) => {
    const tokenSpaced = toSpacedSearchForm(token);
    const tokenCompact = toCompactSearchForm(token);
    return index.fields.some((field) =>
      fieldMatchesToken(field, token, tokenSpaced, tokenCompact),
    );
  });
}

function isLinkedVehicleServerResult(row: ReceiptRecord): boolean {
  if (Array.isArray(row.linkedVehicleNumbers) && row.linkedVehicleNumbers.length > 0) {
    return true;
  }
  return Boolean(
    row.currentVehicleNumber
    && row.currentVehicleNumber.trim()
    && row.currentVehicleNumber.trim() !== row.vehicleNumber.trim(),
  );
}

export function shouldRunProjectedSearchFallback(params: {
  query: string;
  apiSearch: string;
  rows: readonly ReceiptRecord[];
}): boolean {
  const { query, apiSearch, rows } = params;
  if (!apiSearch || !hasEffectiveReceiptSearchQuery(query)) {
    return false;
  }
  if (rows.length === 0) {
    return true;
  }
  if (rows.some(isLinkedVehicleServerResult)) {
    return false;
  }
  if (rows.some((row) => !matchesReceiptSearch(row, query) && !isLinkedVehicleServerResult(row))) {
    return true;
  }
  const wordTokenCount = apiSearch
    .trim()
    .split(/\s+/u)
    .filter((token) => toCompactSearchForm(token).length > 0)
    .length;
  return wordTokenCount >= 2;
}

export function matchesReceiptSearch(receipt: ReceiptRecord, query: string): boolean {
  return matchesReceiptSearchIndex(buildReceiptSearchIndex(receipt), query);
}

function normalizeFiscalYearKey(value: string): string {
  return canonicalizeFiscalYearLabel(value) ?? normalizeReceiptSearchText(value);
}

function buildPlateForms(plate: string): ReceiptSearchFieldForms[] {
  const forms: ReceiptSearchFieldForms[] = [];
  const norm = normalizeReceiptSearchText(plate);
  if (!norm) return forms;
  forms.push({
    norm,
    spaced: toSpacedSearchForm(norm),
    compact: toCompactSearchForm(norm),
  });
  const trailing = plate.match(/[0-9०-९]+$/u)?.[0];
  if (trailing) {
    const trailingNorm = normalizeReceiptSearchText(trailing);
    if (trailingNorm) {
      forms.push({
        norm: trailingNorm,
        spaced: toSpacedSearchForm(trailingNorm),
        compact: toCompactSearchForm(trailingNorm),
      });
    }
  }
  return forms;
}

function buildLinkedVehiclePlateIndex(
  records: readonly ReceiptRecord[],
): Map<ReceiptRecord, ReceiptSearchFieldForms[]> {
  const parent = records.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    let curr = index;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[rootB] = rootA;
  };

  const firstByKey = new Map<string, number>();
  const linkKey = (key: string, index: number) => {
    const existing = firstByKey.get(key);
    if (existing !== undefined) {
      union(existing, index);
    } else {
      firstByKey.set(key, index);
    }
  };

  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (record.billingType === 'GENERAL') continue;
    const uid = normalizeReceiptSearchText(record.vehicleUid ?? '');
    if (uid) linkKey(`uid:${uid}`, i);
    const vid = normalizeReceiptSearchText(record.bill?.content?.vehicle?.id ?? '');
    if (vid) linkKey(`vid:${vid}`, i);
    const plateBucketPrefix = `plate:${vid || 'no-vid'}`;
    const currentPlate = toCompactSearchForm(normalizeReceiptSearchText(record.currentVehicleNumber ?? ''));
    if (currentPlate) linkKey(`${plateBucketPrefix}:${currentPlate}`, i);
    if (Array.isArray(record.linkedVehicleNumbers)) {
      for (const linked of record.linkedVehicleNumbers) {
        const linkedCompact = toCompactSearchForm(normalizeReceiptSearchText(linked));
        if (linkedCompact) linkKey(`${plateBucketPrefix}:${linkedCompact}`, i);
      }
    }
  }

  const groupPlates = new Map<number, Set<string>>();
  for (let i = 0; i < records.length; i += 1) {
    const record = records[i];
    if (record.billingType === 'GENERAL') continue;
    const root = find(i);
    let set = groupPlates.get(root);
    if (!set) {
      set = new Set<string>();
      groupPlates.set(root, set);
    }
    for (const raw of [
      record.vehicleNumber,
      record.currentVehicleNumber,
      ...(Array.isArray(record.linkedVehicleNumbers) ? record.linkedVehicleNumbers : []),
    ]) {
      if (raw && raw.trim()) set.add(raw.trim());
    }
  }

  const formsByRoot = new Map<number, ReceiptSearchFieldForms[]>();
  for (const [root, plates] of groupPlates.entries()) {
    if (plates.size <= 1) continue;
    const forms: ReceiptSearchFieldForms[] = [];
    for (const plate of plates) {
      forms.push(...buildPlateForms(plate));
    }
    formsByRoot.set(root, forms);
  }

  const result = new Map<ReceiptRecord, ReceiptSearchFieldForms[]>();
  for (let i = 0; i < records.length; i += 1) {
    const extraForms = formsByRoot.get(find(i));
    if (extraForms && extraForms.length > 0) {
      result.set(records[i], extraForms);
    }
  }
  return result;
}

export function filterReceiptRecords(params: {
  records: readonly ReceiptRecord[];
  filters: ReceiptFilters;
  fiscalYear: string;
  systemUsers?: readonly Pick<UserRecord, 'name' | 'email'>[];
  searchIndexMap?: ReadonlyMap<ReceiptRecord, ReceiptSearchIndex>;
}): ReceiptRecord[] {
  const {
    records,
    filters,
    fiscalYear,
    systemUsers = [],
    searchIndexMap,
  } = params;

  const normalizedFiscalYear = fiscalYear === 'all' ? '' : normalizeFiscalYearKey(fiscalYear);
  const linkedPlateFormsMap = filters.search.trim()
    ? buildLinkedVehiclePlateIndex(records)
    : null;

  return records.filter((receipt) => {
    const baseIndex = searchIndexMap?.get(receipt) ?? buildReceiptSearchIndex(receipt);
    const linkedPlateForms = linkedPlateFormsMap?.get(receipt);
    const index = linkedPlateForms
      ? { fields: [...baseIndex.fields, ...linkedPlateForms] }
      : baseIndex;
    if (!matchesReceiptSearchIndex(index, filters.search)) return false;

    if (normalizedFiscalYear && normalizeFiscalYearKey(receipt.fiscalYear) !== normalizedFiscalYear) {
      return false;
    }
    if (filters.dateFrom && receipt.paymentDate < filters.dateFrom) return false;
    if (filters.dateTo && receipt.paymentDate > filters.dateTo) return false;
    if (!matchesReceiptBranchFilter(receipt.branchName, filters.branch)) return false;
    if (!matchesReceiptUserFilter(receipt, filters.user, systemUsers)) return false;
    if (filters.status !== 'all' && receipt.status !== filters.status) return false;

    return true;
  });
}
