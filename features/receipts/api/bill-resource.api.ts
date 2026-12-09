import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError, isNotFoundError } from '@/lib/api/errors';
import { logger } from '@/lib/observability/logger';
import {
  fetchAllResourceRows,
  searchResourceFast,
  streamReadResource,
  streamSearchResource,
} from '@/lib/api/stream-resource';
import { receiptsKeys } from '@/lib/query/query-keys';
import { formatBranchReceiptNumber } from '@/lib/receipts/receipt-number-display';
import { parseStoredFileReference, parseStoredFileReferences } from '@/shared/files';
import { deleteBillV1 } from '@/features/billing/api/bills-v1.api';
import type { BillResourceContent, SavedBill } from '@/features/billing/model/bill.types';
import { canonicalizeFiscalYearLabel } from '@/features/billing-rules/api/billingRuleResource';
import {
  fetchFiscalYearManagement,
  type FiscalYearManagementDocument,
} from '@/features/settings/api/fiscal-year-management.api';
import { calculateConfiguredVat } from '@/lib/receipts/vat-apply-rule';
import {
  formatNepaliFiscalYearLabel,
  getNepaliFiscalYear,
} from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import type { ReceiptRecord, ReceiptStatus } from '../model/receipt';

function deriveFiscalYearFromDateString(dateStr: string): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim().replace(/[०-९]/gu, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
  const match = /^(\d{4})[/\-](\d{1,2})[/\-](\d{1,2})/u.exec(trimmed);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day) || month < 1 || month > 12 || day < 1 || day > 32) {
    return null;
  }
  if (year >= 2050) {
    return formatNepaliFiscalYearLabel(month >= 4 ? year : year - 1);
  }
  if (year >= 1990) {
    const adDate = new Date(Date.UTC(year, month - 1, day, 6, 0, 0));
    if (!Number.isNaN(adDate.getTime())) {
      return getNepaliFiscalYear(adDate);
    }
  }
  return null;
}

type JsonRecord = Record<string, unknown>;

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function asRecord(value: unknown): JsonRecord | null {
  const parsed = parseJson(value);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? parsed as JsonRecord
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function readLegacyFiscalYearField(record: JsonRecord): unknown {
  return record.fiscalYear ?? record.fiscal_year ?? record['fiscalYearId'] ?? record['fiscal_year_id'];
}

function stripLegacyFiscalYearKeys(content: JsonRecord, fallbackFiscalYear?: string): JsonRecord {
  const nextContent: JsonRecord = { ...content };
  const existingFiscalYear = text(nextContent.fiscalYear ?? nextContent.fiscal_year);
  const legacyFiscalYear = text(nextContent['fiscalYearId'] ?? nextContent['fiscal_year_id']);
  const resolvedFiscalYear = canonicalizeFiscalYearLabel(existingFiscalYear || legacyFiscalYear || fallbackFiscalYear)
    ?? (existingFiscalYear || legacyFiscalYear || fallbackFiscalYear || '');
  delete nextContent['fiscalYearId'];
  delete nextContent['fiscal_year_id'];
  delete nextContent.fiscal_year;
  if (resolvedFiscalYear) {
    nextContent.fiscalYear = resolvedFiscalYear;
  }
  return nextContent;
}

function number(value: unknown, fallback?: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  if (fallback !== undefined) return fallback;
  throw new Error('BillResource contains an invalid amount.');
}

function requiredText(record: JsonRecord, key: string, context: string): string {
  const value = text(record[key]);
  if (!value) throw new Error(`BillResource is missing ${context}.${key}.`);
  return value;
}

function dateValue(value: unknown): string {
  const normalized = text(value);
  if (!normalized) return '';
  const isoDate = /^(\d{4}-\d{2}-\d{2})(?:T.*)?$/u.exec(normalized);
  return isoDate?.[1] ?? normalized;
}

function resourceId(record: JsonRecord): string {
  for (const key of ['id', 'resourceId', 'resource_id']) {
    const value = text(record[key]);
    if (value) return value;
  }
  throw new Error('BillResource response is missing its resource ID.');
}

function status(value: unknown): ReceiptStatus {
  const normalized = text(value).toUpperCase();
  if (normalized === 'CANCELLED' || normalized === 'CANCELED') return 'CANCELLED';
  if (normalized === 'PENDING' || normalized === 'UNPAID') return 'PENDING';
  return 'PAID';
}

function extractRows(value: unknown): unknown[] {
  const parsed = parseJson(value);
  if (Array.isArray(parsed)) return parsed;
  const record = asRecord(parsed);
  if (!record) throw new Error('Could not read receipts: expected a BillResource list.');
  if ('inner_content' in record) return [record];

  for (const key of ['data', 'items', 'results']) {
    if (record[key] !== undefined) return extractRows(record[key]);
  }
  throw new Error('Could not read receipts: expected a BillResource list.');
}

const parsedBillResourceCache = new WeakMap<object, ReceiptRecord>();

export function parseBillResource(value: unknown): ReceiptRecord {
  if (typeof value === 'object' && value !== null) {
    const cached = parsedBillResourceCache.get(value);
    if (cached) return cached;
  }
  const resource = asRecord(value);
  if (!resource) throw new Error('Could not read receipt: expected a BillResource object.');
  if (resource.resource_name !== undefined && resource.resource_name !== 'BillResource') {
    throw new Error(`Could not read receipt: expected BillResource, received ${text(resource.resource_name)}.`);
  }

  const id = resourceId(resource);
  const content = asRecord(resource.inner_content);
  if (!content) throw new Error('Could not read receipt: BillResource.inner_content is missing.');
  const vehicle = asRecord(content.vehicle) ?? {};
  const customer = asRecord(content.customer);
  const branch = asRecord(content.branch);
  const createdBy = asRecord(content.createdBy ?? content.created_by);
  const fiscalYearRecord = asRecord(content.fiscalYear ?? content.fiscal_year);
  const fiscalYearString = !fiscalYearRecord
    ? text(content.fiscalYear ?? content.fiscal_year)
    : '';
  const rawFiscalYear = text(
    readLegacyFiscalYearField(content)
    ?? fiscalYearRecord?.id
    ?? fiscalYearRecord?.code
    ?? fiscalYearRecord?.name
    ?? content.fiscalYearName
    ?? content.fiscal_year_name,
  );
  const fiscalYear = canonicalizeFiscalYearLabel(rawFiscalYear) ?? rawFiscalYear;
  const rawFiscalYearName = text(
    fiscalYearRecord?.name
    ?? fiscalYearRecord?.code
    ?? fiscalYearString
    ?? content.fiscalYearName
    ?? content.fiscal_year_name,
  );
  const fiscalYearName = canonicalizeFiscalYearLabel(rawFiscalYearName) ?? (rawFiscalYearName || fiscalYear);
  const externalContent = asRecord(resource.external_content ?? resource.externalContent);
  const billingDate = [
    content.billingDate,
    content.billing_date,
    content.paymentDate,
    content.payment_date,
    content.paidAt,
    resource.createdAt,
    resource.created_at,
    externalContent?.createdTime,
  ].map(dateValue).find(Boolean) ?? '';
  if (!branch || !fiscalYear) {
    throw new Error(`Could not read receipt ${id}: branch or fiscal year is missing.`);
  }
  if (!billingDate) {
    throw new Error(`Could not read receipt ${id}: billing date is missing from the bill and resource timestamps.`);
  }
  const billingType = text(content.billingType ?? content.billing_type).toUpperCase() === 'GENERAL'
    || (!content.vehicle && customer)
    ? 'GENERAL'
    : 'MEMBERSHIP';
  const rawItems = parseJson(content.items);
  if (!Array.isArray(rawItems)) throw new Error(`Could not read receipt ${id}: items must be a list.`);
  const items = rawItems.map((item, index) => {
    const row = asRecord(item);
    if (!row) throw new Error(`Could not read receipt ${id}: item ${index + 1} is invalid.`);
    const billingMonths = number(row.billingMonths, 0);
    const frequency: 'ONE_TIME' | 'PERIODIC' | undefined = (
      row.frequency === 'ONE_TIME' || row.frequency === 'PERIODIC'
        ? row.frequency
        : undefined
    );
    const period: 'FISCAL_YEAR' | 'MONTH' | null | undefined = (
      row.period === 'FISCAL_YEAR' || row.period === 'MONTH' || row.period === null
        ? row.period
        : undefined
    );
    const validity: 'SAME_DAY' | 'END_OF_MONTH' | 'END_OF_FISCAL_YEAR' | undefined = (
      row.validity === 'SAME_DAY' || row.validity === 'END_OF_MONTH' || row.validity === 'END_OF_FISCAL_YEAR'
        ? row.validity
        : undefined
    );
    const validUntil = text(row.validUntil ?? row.valid_until);
    const itemNote = text(row.note ?? row.remarks);
    return {
      feeHeadId: text(row.feeHeadId),
      title: text(row.title),
      billingEntityId: text(row.billingEntityId),
      billingEntity: text(row.billingEntity),
      ruleId: text(row.ruleId) || null,
      amount: number(row.amount),
      ...(billingMonths > 0 ? { billingMonths } : {}),
      ...(frequency ? { frequency } : {}),
      ...(period !== undefined ? { period } : {}),
      ...(validity ? { validity } : {}),
      ...(validUntil ? { validUntil } : {}),
      ...(itemNote ? { note: itemNote } : {}),
    };
  });

  const subtotal = number(content.subtotal, items.reduce((sum, item) => sum + item.amount, 0));
  const discount = number(content.discount, 0);
  const vatAmount = number(content.vatAmount ?? content.vat_amount, 0);
  const vatRatePct = number(content.vatRatePct ?? content.vat_rate_pct, 0);
  const vatBillingEntityIds = Array.isArray(content.vatBillingEntityIds)
    ? content.vatBillingEntityIds.filter((id): id is string => typeof id === 'string')
    : [];
  const customerName = text(customer?.name) || text(vehicle.ownerName);
  const customerPhone = text(customer?.phone) || text(vehicle.smsPhone) || text(vehicle.phone);
  const customerAddress = text(customer?.address) || text(vehicle.address);
  const vehicleResourceId = billingType === 'GENERAL'
    ? ''
    : text(vehicle.vehicleResourceId ?? vehicle.vehicle_resource_id ?? content.vehicleResourceId ?? content.vehicle_resource_id);
  const cacheId = billingType === 'GENERAL'
    ? ''
    : text(
      vehicle.cacheId
      ?? vehicle.cache_id
      ?? vehicle.cachedId
      ?? vehicle.cached_id
      ?? content.cacheId
      ?? content.cache_id
      ?? content.cachedId
      ?? content.cached_id,
    );
  const attachments = parseStoredFileReferences(content.attachments);
  const receiptPdf = parseStoredFileReference(content.receiptPdf);
  const normalizedContent: BillResourceContent = {
    billingType,
    ...(vehicleResourceId ? { vehicleResourceId } : {}),
    ...(cacheId ? { cacheId } : {}),
    vehicle: {
      id: text(vehicle.id),
      ...(vehicleResourceId ? { vehicleResourceId } : {}),
      ...(cacheId ? { cacheId } : {}),
      vehicleNumber: text(vehicle.vehicleNumber),
      vehicleType: text(vehicle.vehicleType),
      ownerName: customerName,
      ...(text(vehicle.operatorName) ? { operatorName: text(vehicle.operatorName) } : {}),
      ...(text(vehicle.route) ? { route: text(vehicle.route) } : {}),
      phone: text(vehicle.phone) || customerPhone,
      ...(text(vehicle.smsPhone) ? { smsPhone: text(vehicle.smsPhone) } : {}),
      address: customerAddress,
    },
    ...(customer ? {
      customer: {
        name: customerName,
        phone: customerPhone,
        address: customerAddress,
        panNumber: text(customer.panNumber ?? customer.pan),
      },
    } : {}),
    branch: {
      id: text(branch.id),
      name: requiredText(branch, 'name', 'branch'),
      BranchCode: text(branch.BranchCode ?? branch.branchCode ?? branch.code),
      address: text(branch.address),
      phone: text(branch.phone),
      contactPerson: text(branch.contactPerson),
    },
    fiscalYear,
    fiscalYearName,
    billingDate,
    paidAt: text(content.paidAt) || undefined,
    periodStart: text(content.periodStart),
    periodEnd: text(content.periodEnd),
    billingMonths: number(content.billingMonths, 0),
    items,
    subtotal,
    discount,
    ...(vatAmount > 0 || vatRatePct > 0 ? {
      vatAmount,
      vatRatePct,
      vatBillingEntityIds,
    } : {}),
    total: number(content.total, Math.max(0, subtotal - discount + vatAmount)),
    paymentMethod: text(content.paymentMethod),
    note: text(content.note),
    ...(attachments.length > 0 ? { attachments } : {}),
    ...(receiptPdf ? { receiptPdf } : {}),
    ...(createdBy ? {
      createdBy: {
        id: text(createdBy.id),
        name: text(createdBy.name ?? createdBy.displayName),
        username: text(createdBy.username ?? createdBy.email),
      },
    } : {}),
  };
  const receiptNumber = formatBranchReceiptNumber(normalizedContent.branch.BranchCode, id);
  const createdAt = text(resource.createdAt ?? resource.created_at)
    || text(content.paidAt)
    || `${normalizedContent.billingDate}T00:00:00`;
  const bill: SavedBill = { id, receiptNumber, createdAt, content: normalizedContent };
  const finalDigits = normalizedContent.vehicle.vehicleNumber.match(/[0-9०-९]+$/u)?.[0] ?? '';
  const firstItemEntity = normalizedContent.items.find((item) => item.billingEntity)?.billingEntity ?? '';
  const history = auditHistory(content);
  const printHistory = history.filter((entry) => entry.action === 'PRINTED');
  const printedCopyCount = printHistory.reduce((total, entry) => {
    const copies = Number(entry.copyCount ?? entry.copies ?? 1);
    return total + (Number.isInteger(copies) && copies > 0 ? copies : 1);
  }, 0);
  const lastPrintedAt = printHistory.map((entry) => text(entry.at)).filter(Boolean).at(-1);
  const lastCorrection = history.filter((entry) => entry.action === 'CORRECTED').at(-1);

  const memberNumber = text(
    vehicle.memberNumber
    ?? vehicle.member_number
    ?? content.memberNumber
    ?? content.member_number,
  ) || (billingType === 'GENERAL' ? '' : normalizedContent.vehicle.id);

  const parsedRecord: ReceiptRecord = {
    id,
    billingType,
    customerPhone,
    customerPanNumber: text(customer?.panNumber ?? customer?.pan),
    receiptNumber,
    memberNumber,
    fiscalYear: normalizedContent.fiscalYearName,
    vehicleNumber: normalizedContent.vehicle.vehicleNumber,
    finalDigits,
    customerName: customerName || '—',
    organizationName: text(customer?.organizationName)
      || text(vehicle.organizationName ?? vehicle.companyName)
      || firstItemEntity,
    billingDate: normalizedContent.billingDate,
    paymentDate: normalizedContent.billingDate,
    validUntil: normalizedContent.periodEnd,
    paymentMethod: normalizedContent.paymentMethod,
    status: status(resource.status ?? content.status),
    totalAmount: normalizedContent.total,
    branchName: normalizedContent.branch.name,
    userName: text(
      createdBy?.name
      ?? createdBy?.username
      ??
      resource.userName
      ?? resource.username
      ?? resource.createdByName
      ?? resource.createdByUsername
      ?? resource.created_by_name
      ?? content.userName
      ?? content.username
      ?? content.createdByUsername,
    ) || '—',
    bill,
    resourceContent: content,
    externalContent: resource.external_content ?? resource.externalContent ?? null,
    printedCopyCount,
    lastPrintedAt,
    lastCorrection: lastCorrection
      ? { reason: text(lastCorrection.reason), at: text(lastCorrection.at) }
      : undefined,
  };
  if (typeof value === 'object' && value !== null) {
    parsedBillResourceCache.set(value, parsedRecord);
  }
  return parsedRecord;
}

export interface ReceiptCorrection {
  billingDate: string;
  periodStart: string;
  periodEnd: string;
  paymentMethod: string;
  items: BillResourceContent['items'];
  note: string;
}

function auditHistory(content: JsonRecord): JsonRecord[] {
  const value = content.auditHistory;
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is JsonRecord => Boolean(entry && typeof entry === 'object' && !Array.isArray(entry)));
}

function resourceIdValue(id: string): string | number {
  return /^\d+$/u.test(id) ? Number(id) : id;
}

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

async function updateReceiptResource(
  receipt: ReceiptRecord,
  content: JsonRecord,
  externalContent: unknown = receipt.externalContent ?? null,
): Promise<void> {
  await apiClient.put<void>(endpoints.resources.bill.update(receipt.id), {
    id: resourceIdValue(receipt.id),
    resource_name: 'BillResource',
    inner_content: content,
    external_content: externalContent,
  });
}

export async function recordReceiptPrint(
  id: string,
  resourceContent: unknown,
  externalContent: unknown,
  copyCount: number,
): Promise<Record<string, unknown>> {
  if (!Number.isInteger(copyCount) || copyCount < 1 || copyCount > 5) {
    throw new Error('प्रतिलिपि संख्या १ देखि ५ सम्म हुनुपर्छ।');
  }
  const content = asRecord(resourceContent);
  if (!content) throw new Error('रसिदको विवरण उपलब्ध नभएकाले प्रिन्ट अभिलेख राख्न सकिएन।');
  const at = new Date().toISOString();
  const updatedContent = stripLegacyFiscalYearKeys({
    ...content,
    auditHistory: [
      ...auditHistory(content),
      { action: 'PRINTED', copyCount, at },
    ],
  });
  await apiClient.put<void>(endpoints.resources.bill.update(id), {
    id: resourceIdValue(id),
    resource_name: 'BillResource',
    inner_content: updatedContent,
    external_content: externalContent ?? null,
  });
  return updatedContent;
}

export async function cancelReceipt(receipt: ReceiptRecord, reason: string): Promise<void> {
  const normalizedReason = reason.trim();
  if (!normalizedReason) throw new Error('रसिद रद्द गर्ने कारण लेख्नुहोस्।');
  const content = receipt.resourceContent ?? asRecord(receipt.bill.content);
  if (!content) throw new Error('BillResource content is unavailable.');
  const { receiptPdf: _staleReceiptPdf, ...contentWithoutReceiptPdf } = content;
  void _staleReceiptPdf;
  const cancelledAt = new Date().toISOString();
  await updateReceiptResource(receipt, stripLegacyFiscalYearKeys({
    ...contentWithoutReceiptPdf,
    status: 'CANCELLED',
    auditHistory: [
      ...auditHistory(content),
      { action: 'CANCELLED', reason: normalizedReason, at: cancelledAt },
    ],
  }, receipt.bill.content.fiscalYear));
}

export async function deleteReceipt(receipt: ReceiptRecord, reason: string): Promise<void> {
  const normalizedReason = reason.trim();
  if (!normalizedReason) throw new Error('रसिद हटाउने कारण लेख्नुहोस्।');
  try {
    await deleteBillV1(receipt.id);
  } catch (error) {
    if (!isNotFoundError(error)) {
      throw error;
    }
    await apiClient.delete<void>(endpoints.resources.bill.delete(receipt.id));
  }
}

export async function correctReceipt(
  receipt: ReceiptRecord,
  correction: ReceiptCorrection,
  reason: string,
): Promise<void> {
  const normalizedReason = reason.trim();
  if (!normalizedReason) throw new Error('रसिद सुधार गर्ने कारण लेख्नुहोस्।');
  const billingDate = correction.billingDate.trim();
  const periodStart = correction.periodStart.trim();
  const periodEnd = correction.periodEnd.trim();
  const paymentMethod = correction.paymentMethod.trim();
  if (!billingDate || !periodStart || !periodEnd || !paymentMethod) {
    throw new Error('भुक्तानी विधि र सबै मितिहरू आवश्यक छन्।');
  }
  const dates = [billingDate, periodStart, periodEnd];
  if (dates.some((date) => !isValidIsoDate(date))) {
    throw new Error('भुक्तानी र सेवा अवधिका मितिहरू मान्य हुनुपर्छ।');
  }
  if (periodStart > periodEnd) throw new Error('सेवा सुरु मिति समाप्ति मितिभन्दा पछि हुन मिल्दैन।');
  if (!correction.items.length) throw new Error('कम्तीमा एउटा शुल्क शीर्षक आवश्यक छ।');
  const items = correction.items.map((item) => {
    if (!item.title.trim() || !Number.isFinite(item.amount) || item.amount < 0) {
      throw new Error('शुल्क शीर्षक र मान्य रकम आवश्यक छन्।');
    }
    return { ...item, title: item.title.trim() };
  });
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  if (!Number.isFinite(subtotal)) throw new Error('शुल्कको जम्मा रकम मान्य छैन।');

  const content = receipt.resourceContent ?? asRecord(receipt.bill.content);
  if (!content) throw new Error('BillResource content is unavailable.');
  const { receiptPdf: _staleReceiptPdf, ...contentWithoutReceiptPdf } = content;
  void _staleReceiptPdf;
  const vehicle = asRecord(content.vehicle);
  if (!vehicle) throw new Error('BillResource मा सवारी विवरण उपलब्ध छैन।');
  const discount = number(content.discount, 0);
  const vatRatePct = number(content.vatRatePct, 0);
  const vatBillingEntityIds = Array.isArray(content.vatBillingEntityIds)
    ? content.vatBillingEntityIds.filter((id): id is string => typeof id === 'string')
    : [];
  const vat = calculateConfiguredVat({
    items,
    subtotal,
    discount,
    enabled: vatRatePct > 0,
    rate: vatRatePct,
    billingEntityIds: vatBillingEntityIds,
  });
  const correctedAt = new Date().toISOString();
  await updateReceiptResource(receipt, stripLegacyFiscalYearKeys({
    ...contentWithoutReceiptPdf,
    vehicle,
    billingDate,
    periodStart,
    periodEnd,
    paymentMethod,
    items,
    subtotal,
    vatAmount: vat.vatAmount,
    vatRatePct: vat.vatRatePct,
    vatBillingEntityIds: vat.billingEntityIds,
    total: Math.max(0, subtotal - discount + vat.vatAmount),
    note: correction.note.trim(),
    auditHistory: [
      ...auditHistory(content),
      { action: 'CORRECTED', reason: normalizedReason, at: correctedAt },
    ],
  }, receipt.bill.content.fiscalYear));
}

type FiscalYearLookup = {
  legacyFiscalYearIdMap: Map<string, string>;
  fiscalYearNames: Map<string, string>;
};

function buildFiscalYearLookup(settings: FiscalYearManagementDocument): FiscalYearLookup {
  const legacyFiscalYearIdMap = new Map<string, string>();
  for (const record of settings.rawSettingRecords) {
    const inner = asRecord(record.inner_content ?? record.innerContent);
    if (inner?.key !== 'fiscal-year-management' || !Array.isArray(inner.fiscalYears)) continue;
    for (const item of inner.fiscalYears) {
      const fy = asRecord(item);
      const itemId = fy ? text(fy.id) : '';
      const label = fy ? canonicalizeFiscalYearLabel(text(fy.code) || text(fy.name)) : null;
      if (itemId && label) legacyFiscalYearIdMap.set(itemId, label);
    }
  }
  const fiscalYearNames = new Map<string, string>([
    ...legacyFiscalYearIdMap.entries(),
    ...settings.fiscalYears.map((year): [string, string] => [year.id, year.name]),
  ]);
  return { legacyFiscalYearIdMap, fiscalYearNames };
}

function applyFiscalYearLookup(
  receipts: ReceiptRecord[],
  lookup: FiscalYearLookup | undefined,
): ReceiptRecord[] {
  if (!lookup || receipts.length === 0) return receipts;
  const { legacyFiscalYearIdMap, fiscalYearNames } = lookup;
  return receipts.map((receipt) => {
    const currentYear = receipt.bill.content.fiscalYear;
    const mappedName = fiscalYearNames.get(currentYear);
    const canonicalFromName = canonicalizeFiscalYearLabel(receipt.bill.content.fiscalYearName);
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(currentYear);
    const resolvedFiscalYear = mappedName
      ?? canonicalFromName
      ?? (isUuid ? deriveFiscalYearFromDateString(receipt.billingDate) : null)
      ?? receipt.bill.content.fiscalYearName;
    const nextFiscalYear = canonicalizeFiscalYearLabel(currentYear)
      ?? (legacyFiscalYearIdMap.has(currentYear) || isUuid
        ? canonicalizeFiscalYearLabel(resolvedFiscalYear) ?? currentYear
        : currentYear);
    if (resolvedFiscalYear === receipt.fiscalYear && nextFiscalYear === currentYear) {
      return receipt;
    }
    return {
      ...receipt,
      fiscalYear: resolvedFiscalYear,
      bill: {
        ...receipt.bill,
        content: {
          ...receipt.bill.content,
          fiscalYear: nextFiscalYear,
          fiscalYearName: resolvedFiscalYear,
        },
      },
    };
  });
}

function parseBillResourcesSafely(rawRows: readonly unknown[]): ReceiptRecord[] {
  const parsed: ReceiptRecord[] = [];
  let skippedCount = 0;
  let sampleError = '';
  for (const row of rawRows) {
    try {
      parsed.push(parseBillResource(row));
    } catch (error) {
      skippedCount += 1;
      if (!sampleError && error instanceof Error) {
        sampleError = error.message;
      }
    }
  }
  if (skippedCount > 0) {
    logger.warn('Skipped invalid or incomplete BillResource rows', {
      skippedCount,
      totalCount: rawRows.length,
      sampleError,
    });
  }
  return parsed;
}

async function resolveReceiptsWithFiscalYears(
  rawPayload: unknown,
  fiscalYearSettings?: FiscalYearManagementDocument,
): Promise<ReceiptRecord[]> {
  const receipts = parseBillResourcesSafely(extractRows(rawPayload));
  if (receipts.length === 0) return [];
  const settings = fiscalYearSettings ?? await fetchFiscalYearManagement();
  return applyFiscalYearLookup(receipts, buildFiscalYearLookup(settings));
}

function getFiscalYearSettingsPromise(
  fiscalYearSettings?: FiscalYearManagementDocument,
): Promise<FiscalYearManagementDocument | undefined> {
  if (fiscalYearSettings) return Promise.resolve(fiscalYearSettings);
  return fetchFiscalYearManagement().catch(() => undefined);
}

export async function fetchReceipts(
  signal?: AbortSignal,
  fiscalYearSettings?: FiscalYearManagementDocument,
): Promise<ReceiptRecord[]> {
  const [payload, resolvedSettings] = await Promise.all([
    fetchAllResourceRows(endpoints.resources.bill, { signal }),
    fiscalYearSettings ? Promise.resolve(fiscalYearSettings) : fetchFiscalYearManagement(),
  ]);

  return resolveReceiptsWithFiscalYears(payload, resolvedSettings);
}

export async function streamReceipts(options?: {
  signal?: AbortSignal;
  fiscalYearSettings?: FiscalYearManagementDocument;
  onBatch?: (records: ReceiptRecord[]) => void;
}): Promise<ReceiptRecord[]> {
  const lookupPromise = getFiscalYearSettingsPromise(options?.fiscalYearSettings)
    .then((settings) => (settings ? buildFiscalYearLookup(settings) : undefined));
  let resolvedLookup: FiscalYearLookup | undefined;
  void lookupPromise.then((lookup) => {
    resolvedLookup = lookup;
  });

  const rawRows = await streamReadResource(endpoints.resources.bill, {
    batchSize: 100,
    offset: 'none',
    batchCount: 'all',
    signal: options?.signal,
    onBatch: options?.onBatch
      ? (accumulated) => {
          const parsed = parseBillResourcesSafely(accumulated);
          options.onBatch?.(applyFiscalYearLookup(parsed, resolvedLookup));
        }
      : undefined,
  });

  const finalLookup = await lookupPromise;
  return applyFiscalYearLookup(parseBillResourcesSafely(rawRows), finalLookup);
}

export async function searchReceiptsByField(
  field: string,
  value: string,
  options?: {
    searchLimit?: number | 'all';
    signal?: AbortSignal;
    fiscalYearSettings?: FiscalYearManagementDocument;
  },
): Promise<ReceiptRecord[]> {
  const trimmedValue = value.trim();
  if (!trimmedValue) return [];
  const [payload, resolvedSettings] = await Promise.all([
    searchResourceFast(endpoints.resources.bill, {
      field,
      value: trimmedValue,
      limit: options?.searchLimit ?? 'all',
      signal: options?.signal,
    }),
    getFiscalYearSettingsPromise(options?.fiscalYearSettings),
  ]);
  const settings = resolvedSettings ?? await fetchFiscalYearManagement();
  return resolveReceiptsWithFiscalYears(payload, settings);
}

function normalizeReceiptVehicleNumberKey(value: string | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function receiptMatchesAnyVehicleTarget(
  receipt: ReceiptRecord,
  targetNumbers: ReadonlySet<string>,
  targetIds: ReadonlySet<string>,
): boolean {
  const receiptVehicleId = (receipt.bill?.content?.vehicle?.id ?? '').trim().toLocaleLowerCase();
  if (receiptVehicleId && targetIds.has(receiptVehicleId)) {
    return true;
  }
  const receiptNumber = normalizeReceiptVehicleNumberKey(
    receipt.bill?.content?.vehicle?.vehicleNumber || receipt.vehicleNumber,
  );
  return Boolean(receiptNumber && targetNumbers.has(receiptNumber));
}

export async function fetchReceiptsByVehicle(
  vehicleNumber: string,
  vehicleId?: string,
  options?: {
    signal?: AbortSignal;
    fiscalYearSettings?: FiscalYearManagementDocument;
    alternateVehicleNumbers?: readonly string[];
    alternateVehicleIds?: readonly string[];
  },
): Promise<ReceiptRecord[]> {
  const vehicleNumbers = Array.from(new Set(
    [vehicleNumber, ...(options?.alternateVehicleNumbers ?? [])]
      .map((value) => (value ?? '').trim())
      .filter(Boolean),
  ));
  const vehicleIds = Array.from(new Set(
    [vehicleId, ...(options?.alternateVehicleIds ?? [])]
      .map((value) => (value ?? '').trim())
      .filter(Boolean),
  ));
  if (vehicleNumbers.length === 0 && vehicleIds.length === 0) return [];

  const settingsPromise = getFiscalYearSettingsPromise(options?.fiscalYearSettings);
  let rows: unknown[] | null = null;
  let usedUnifiedEndpoint = false;
  try {
    const unifiedPayload = await apiClient.get<unknown>(
      endpoints.bills.byVehicle({
        ...(vehicleNumbers[0] ? { vehicleNumber: vehicleNumbers[0] } : {}),
        ...(vehicleIds[0] ? { vehicleId: vehicleIds[0] } : {}),
        ...(vehicleNumbers.length > 1 ? { altVehicleNumbers: vehicleNumbers.slice(1).join(',') } : {}),
        ...(vehicleIds.length > 1 ? { altVehicleIds: vehicleIds.slice(1).join(',') } : {}),
        limit: 50,
      }),
      { signal: options?.signal },
    );
    const extracted = extractRows(unifiedPayload);
    if (Array.isArray(extracted)) {
      rows = extracted;
      usedUnifiedEndpoint = true;
    }
  } catch (error) {
    const isUnsupported = (
      (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501))
      || (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message))
    );
    if (!isUnsupported) {
      throw error;
    }
  }

  if (rows === null) {
    const searchBatches = await Promise.all([
      ...vehicleNumbers.map((num) => searchResourceFast(endpoints.resources.bill, {
        field: 'vehicleNumber',
        value: num,
        limit: 50,
        signal: options?.signal,
      })),
      ...vehicleIds.map((id) => searchResourceFast(endpoints.resources.bill, {
        field: 'id',
        value: id,
        limit: 50,
        signal: options?.signal,
      })),
    ]);
    rows = searchBatches.flat();
  }
  if (rows.length === 0) return [];

  const settings = (await settingsPromise) ?? await fetchFiscalYearManagement();
  const parsed = await resolveReceiptsWithFiscalYears(rows, settings);
  const targetNumberKeys = new Set(
    vehicleNumbers.map(normalizeReceiptVehicleNumberKey).filter(Boolean),
  );
  const targetIdKeys = new Set(
    vehicleIds.map((id) => id.toLocaleLowerCase()).filter(Boolean),
  );

  const byId = new Map<string, ReceiptRecord>();
  for (const receipt of parsed) {
    if (!usedUnifiedEndpoint && !receiptMatchesAnyVehicleTarget(receipt, targetNumberKeys, targetIdKeys)) continue;
    if (!byId.has(receipt.id)) byId.set(receipt.id, receipt);
  }
  return Array.from(byId.values());
}

export async function fetchReceiptsByFiscalYear(
  fiscalYear: string,
  options?: {
    signal?: AbortSignal;
    fiscalYearSettings?: FiscalYearManagementDocument;
  },
): Promise<ReceiptRecord[]> {
  const trimmedFiscalYear = fiscalYear.trim();
  if (!trimmedFiscalYear || trimmedFiscalYear === 'all') {
    return fetchReceipts(options?.signal, options?.fiscalYearSettings);
  }

  const [payload, resolvedSettings] = await Promise.all([
    searchResourceFast(endpoints.resources.bill, {
      field: 'fiscalYear',
      value: trimmedFiscalYear,
      limit: 'all',
      signal: options?.signal,
    }),
    options?.fiscalYearSettings ? Promise.resolve(options.fiscalYearSettings) : fetchFiscalYearManagement(),
  ]);

  return resolveReceiptsWithFiscalYears(payload, resolvedSettings);
}

export async function streamReceiptsByFiscalYear(
  fiscalYear: string,
  options?: {
    signal?: AbortSignal;
    fiscalYearSettings?: FiscalYearManagementDocument;
    onBatch?: (records: ReceiptRecord[]) => void;
  },
): Promise<ReceiptRecord[]> {
  const trimmedFiscalYear = fiscalYear.trim();
  if (!trimmedFiscalYear || trimmedFiscalYear === 'all') {
    return streamReceipts(options);
  }

  const lookupPromise = getFiscalYearSettingsPromise(options?.fiscalYearSettings)
    .then((settings) => (settings ? buildFiscalYearLookup(settings) : undefined));
  let resolvedLookup: FiscalYearLookup | undefined;
  void lookupPromise.then((lookup) => {
    resolvedLookup = lookup;
  });

  const rawRows = await streamSearchResource(endpoints.resources.bill, {
    field: 'fiscalYear',
    value: trimmedFiscalYear,
    limit: 100,
    offset: 0,
    signal: options?.signal,
    onBatch: options?.onBatch
      ? (accumulated) => {
          const parsed = parseBillResourcesSafely(accumulated);
          options.onBatch?.(applyFiscalYearLookup(parsed, resolvedLookup));
        }
      : undefined,
  });

  const finalLookup = await lookupPromise;
  return applyFiscalYearLookup(parseBillResourcesSafely(rawRows), finalLookup);
}

export { receiptsKeys };
