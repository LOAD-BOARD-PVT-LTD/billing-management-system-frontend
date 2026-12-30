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
import {
  deleteBillV1,
  repairBillV1,
  type RepairBillV1ItemInput,
  type RepairBillV1Payload,
  type RepairBillV1Response,
} from '@/features/billing/api/bills-v1.api';
import type { BillResourceContent, SavedBill } from '@/features/billing/model/bill.types';
import { canonicalizeFiscalYearLabel } from '@/features/billing-rules/api/billingRuleResource';
import {
  fetchFiscalYearManagement,
  type FiscalYearManagementDocument,
} from '@/features/settings/api/fiscal-year-management.api';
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

function validDateValue(value: unknown): string {
  const candidate = dateValue(value);
  if (!candidate) return '';
  const ascii = candidate.replace(/[०-९]/gu, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/u.exec(ascii);
  if (!match) return '';
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (year < 1990 || month < 1 || month > 12 || day < 1 || day > 32) {
    return '';
  }
  return candidate;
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
  if (
    normalized === 'CANCELLED'
    || normalized === 'CANCELED'
    || normalized === 'VOID'
    || normalized === 'DELETED'
    || normalized === 'AMENDED'
    || normalized === 'ROLLED_BACK'
  ) {
    return 'CANCELLED';
  }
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

export type ReceiptBillItem = BillResourceContent['items'][number] & {
  periodId?: string;
  billingPeriodType?: string;
  fiscalYear?: string;
  remarks?: string;
};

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
  const branchRecord = asRecord(content.branch);
  const fallbackBranchName = (
    (!branchRecord ? text(content.branch) : '')
    || text(
      content.branchName
      ?? content.branch_name
      ?? content.sanghBranch
      ?? content.sangh_branch
      ?? resource.branchName
      ?? resource.branch_name
      ?? resource.sanghBranch
      ?? resource.sangh_branch,
    )
  );
  const fallbackBranchId = text(content.branchId ?? content.branch_id ?? resource.branchId ?? resource.branch_id);
  const fallbackBranchCode = text(
    content.BranchCode
    ?? content.branchCode
    ?? content.branch_code
    ?? resource.BranchCode
    ?? resource.branchCode,
  );
  const branch: JsonRecord | null = branchRecord
    ? {
        ...branchRecord,
        name: text(branchRecord.name) || fallbackBranchName || fallbackBranchCode,
      }
    : (fallbackBranchName || fallbackBranchCode)
      ? {
          id: fallbackBranchId,
          name: fallbackBranchName || fallbackBranchCode,
          BranchCode: fallbackBranchCode,
          address: '',
          phone: '',
          contactPerson: '',
        }
      : null;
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
  const externalContent = asRecord(resource.external_content ?? resource.externalContent);
  const dateCandidates = [
    content.billingDate,
    content.billing_date,
    content.paymentDate,
    content.payment_date,
    content.paidAt,
    resource.createdAt,
    resource.created_at,
    externalContent?.createdTime,
  ];
  const billingDate = dateCandidates.map(validDateValue).find(Boolean)
    ?? dateCandidates.map(dateValue).find(Boolean)
    ?? '';
  const resolvedRawFiscalYear = rawFiscalYear || (billingDate ? (deriveFiscalYearFromDateString(billingDate) ?? '') : '');
  const fiscalYear = canonicalizeFiscalYearLabel(resolvedRawFiscalYear) ?? resolvedRawFiscalYear;
  const rawFiscalYearName = text(
    fiscalYearRecord?.name
    ?? fiscalYearRecord?.code
    ?? fiscalYearString
    ?? content.fiscalYearName
    ?? content.fiscal_year_name,
  );
  const fiscalYearName = canonicalizeFiscalYearLabel(rawFiscalYearName) ?? (rawFiscalYearName || fiscalYear);
  if (!branch || !text(branch.name) || !fiscalYear) {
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
    const periodId = text(row.periodId ?? row.period_id);
    const billingPeriodType = text(
      row.billingPeriodType ?? row.billing_period_type ?? row.periodType ?? row.period_type,
    );
    const itemFiscalYearRaw = text(
      row.fiscalYear ?? row.fiscal_year ?? row.fiscalYearName ?? row.fiscal_year_name,
    );
    const itemFiscalYear = canonicalizeFiscalYearLabel(itemFiscalYearRaw) ?? itemFiscalYearRaw;
    const itemRemarks = text(row.remarks);
    const itemNote = text(row.note ?? row.remarks);
    const rate = row.rate !== undefined && row.rate !== null ? number(row.rate, 0) : undefined;
    const quantity = row.quantity !== undefined && row.quantity !== null ? number(row.quantity, 0) : undefined;
    const count = row.count !== undefined && row.count !== null ? number(row.count, 0) : undefined;
    const billingYears = row.billingYears !== undefined && row.billingYears !== null ? number(row.billingYears, 0) : undefined;
    return {
      feeHeadId: text(row.feeHeadId ?? row.fee_head_id),
      title: text(row.title ?? row.feeTitle ?? row.fee_title ?? row.feeHeadName ?? row.fee_head_name ?? row.description ?? row.name),
      billingEntityId: text(row.billingEntityId ?? row.billing_entity_id),
      billingEntity: text(row.billingEntity ?? row.billing_entity),
      ruleId: text(row.ruleId ?? row.rule_id) || null,
      amount: number(row.amount),
      ...(billingMonths > 0 ? { billingMonths } : {}),
      ...(billingYears !== undefined && billingYears > 0 ? { billingYears } : {}),
      ...(rate !== undefined && Number.isFinite(rate) ? { rate } : {}),
      ...(quantity !== undefined && quantity > 0 ? { quantity } : {}),
      ...(count !== undefined && count > 0 ? { count } : {}),
      ...(Array.isArray(row.periods) ? { periods: row.periods } : {}),
      ...(frequency ? { frequency } : {}),
      ...(period !== undefined ? { period } : {}),
      ...(validity ? { validity } : {}),
      ...(validUntil ? { validUntil } : {}),
      ...(periodId ? { periodId } : {}),
      ...(billingPeriodType ? { billingPeriodType } : {}),
      ...(itemFiscalYear ? { fiscalYear: itemFiscalYear } : {}),
      ...(itemRemarks ? { remarks: itemRemarks } : {}),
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
      id: text(branch.id) || fallbackBranchId,
      name: requiredText(branch, 'name', 'branch'),
      BranchCode: text(branch.BranchCode ?? branch.branchCode ?? branch.code) || fallbackBranchCode,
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
  const explicitReceiptNumber = text(
    content.receiptNumber
    ?? content.receipt_number
    ?? resource.receiptNumber
    ?? resource.receipt_number,
  );
  const effectiveBranchCode = normalizedContent.branch.BranchCode
    || (explicitReceiptNumber.includes('.') ? explicitReceiptNumber.slice(0, explicitReceiptNumber.lastIndexOf('.')).trim() : '');
  if (!normalizedContent.branch.BranchCode && effectiveBranchCode) {
    normalizedContent.branch.BranchCode = effectiveBranchCode;
  }
  const receiptNumber = explicitReceiptNumber
    || (normalizedContent.branch.BranchCode
      ? formatBranchReceiptNumber(normalizedContent.branch.BranchCode, id)
      : id);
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
  const repairActions = new Set(['CORRECTED', 'REPAIRED', 'REPAIR', 'REPAIR_INVOICE']);
  const lastCorrectionEntry = history
    .filter((entry) => repairActions.has(text(entry.action).toUpperCase()))
    .at(-1);
  const lastCorrectionRecord = asRecord(
    content.lastCorrection
    ?? content.last_correction
    ?? content.lastRepair
    ?? content.last_repair
    ?? resource.lastCorrection
    ?? resource.last_correction
    ?? resource.lastRepair
    ?? resource.last_repair,
  );
  const explicitRepairedFlag = Boolean(
    content.isRepaired === true
    || content.is_repaired === true
    || content.repaired === true
    || resource.isRepaired === true
    || resource.is_repaired === true
    || resource.repaired === true
    || text(content.archivedBillId ?? content.archived_bill_id ?? resource.archivedBillId ?? resource.archived_bill_id)
    || number(content.repairCount ?? content.repair_count ?? resource.repairCount ?? resource.repair_count, 0) > 0,
  );
  const repairedReason = text(
    lastCorrectionEntry?.reason
    ?? lastCorrectionRecord?.reason
    ?? content.repairReason
    ?? content.repair_reason
    ?? resource.repairReason
    ?? resource.repair_reason,
  );
  const repairedAt = text(
    lastCorrectionEntry?.at
    ?? lastCorrectionRecord?.at
    ?? lastCorrectionRecord?.repairedAt
    ?? content.repairedAt
    ?? content.repaired_at
    ?? resource.repairedAt
    ?? resource.repaired_at,
  );
  const isRepaired = Boolean(
    lastCorrectionEntry
    || lastCorrectionRecord
    || explicitRepairedFlag
    || repairedAt
    || repairedReason,
  );

  const memberNumber = text(
    vehicle.memberNumber
    ?? vehicle.member_number
    ?? content.memberNumber
    ?? content.member_number,
  ) || (billingType === 'GENERAL' ? '' : normalizedContent.vehicle.id);
  const currentVehicleNumber = text(
    resource.currentVehicleNumber
    ?? resource.current_vehicle_number
    ?? content.currentVehicleNumber
    ?? content.current_vehicle_number,
  );

  const parsedRecord: ReceiptRecord = {
    id,
    billingType,
    customerPhone,
    customerPanNumber: text(customer?.panNumber ?? customer?.pan),
    receiptNumber,
    memberNumber,
    fiscalYear: normalizedContent.fiscalYearName,
    vehicleNumber: normalizedContent.vehicle.vehicleNumber,
    ...(currentVehicleNumber ? { currentVehicleNumber } : {}),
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
    ...(isRepaired ? {
      isRepaired: true,
      lastCorrection: { reason: repairedReason, at: repairedAt },
    } : {}),
  };
  if (typeof value === 'object' && value !== null) {
    parsedBillResourceCache.set(value, parsedRecord);
  }
  return parsedRecord;
}

export interface ReceiptCorrection {
  billingDate: string;
  periodStart?: string;
  periodEnd: string;
  paymentMethod: string;
  items: BillResourceContent['items'];
  note?: string;
}

export type ReceiptRepairInput = ReceiptCorrection;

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

function normalizeRepairItem(item: ReceiptBillItem): RepairBillV1ItemInput {
  const title = item.title.trim();
  const billingMonths = typeof item.billingMonths === 'number' && Number.isFinite(item.billingMonths) && item.billingMonths > 0
    ? item.billingMonths
    : undefined;
  return {
    title,
    amount: item.amount,
    ...(item.feeHeadId ? { feeHeadId: item.feeHeadId } : {}),
    ...(item.billingEntityId ? { billingEntityId: item.billingEntityId } : {}),
    ...(item.billingEntity ? { billingEntity: item.billingEntity } : {}),
    ...(item.ruleId ? { ruleId: item.ruleId } : {}),
    ...(billingMonths !== undefined ? { billingMonths } : {}),
    ...(item.frequency ? { frequency: item.frequency } : {}),
    ...(item.period !== undefined ? { period: item.period } : {}),
    ...(item.validity ? { validity: item.validity } : {}),
    ...(item.validUntil ? { validUntil: item.validUntil } : {}),
    ...(item.periodId ? { periodId: item.periodId } : {}),
    ...(item.billingPeriodType ? { billingPeriodType: item.billingPeriodType } : {}),
    ...(item.fiscalYear ? { fiscalYear: item.fiscalYear } : {}),
    ...(item.remarks ? { remarks: item.remarks } : {}),
    ...(item.note ? { note: item.note } : {}),
  };
}

export function buildReceiptRepairPayload(
  receipt: ReceiptRecord,
  correction: ReceiptCorrection,
  reason: string,
): RepairBillV1Payload {
  const normalizedReason = (reason ?? '').trim();
  if (!normalizedReason) {
    throw new Error('सुधार गर्ने कारण अनिवार्य छ।');
  }
  const billingDate = correction.billingDate.trim();
  const periodStart = (correction.periodStart ?? receipt.bill.content.periodStart ?? '').trim();
  const periodEnd = correction.periodEnd.trim();
  const paymentMethod = correction.paymentMethod.trim();
  const originalPeriodEnd = (receipt.bill.content.periodEnd || receipt.validUntil || '').trim();
  const requiresPeriodEnd = receipt.billingType === 'MEMBERSHIP' || Boolean(originalPeriodEnd);

  if (!billingDate || !paymentMethod || (requiresPeriodEnd && !periodEnd)) {
    throw new Error('भुक्तानी विधि र आवश्यक मितिहरू आवश्यक छन्।');
  }
  if (!isValidIsoDate(billingDate) || (periodEnd && !isValidIsoDate(periodEnd))) {
    throw new Error('भुक्तानी र सेवा अवधिका मितिहरू मान्य हुनुपर्छ।');
  }
  if (periodStart && periodEnd && isValidIsoDate(periodStart) && periodStart > periodEnd) {
    throw new Error('सेवा सुरु मिति समाप्ति मितिभन्दा पछि हुन मिल्दैन।');
  }
  if (!correction.items.length) {
    throw new Error('कम्तीमा एउटा शुल्क शीर्षक आवश्यक छ।');
  }

  const items = correction.items.map((item) => {
    const title = item.title.trim();
    if (!title || !Number.isFinite(item.amount) || item.amount < 0) {
      throw new Error('शुल्क शीर्षक र मान्य रकम आवश्यक छन्।');
    }
    return normalizeRepairItem(item);
  });
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0);
  if (!Number.isFinite(subtotal)) {
    throw new Error('शुल्कको जम्मा रकम मान्य छैन।');
  }

  const originalPaymentMethod = (receipt.bill.content.paymentMethod || receipt.paymentMethod || '').trim();
  const originalBillingDate = (receipt.bill.content.billingDate || receipt.billingDate || '').trim();
  const originalNote = (receipt.bill.content.note ?? '').trim();
  const nextNote = correction.note !== undefined ? correction.note.trim() : originalNote;
  const originalItems = receipt.bill.content.items.map(normalizeRepairItem);
  const payload: Omit<RepairBillV1Payload, 'reason'> = {};
  let hasChanges = false;
  if (paymentMethod !== originalPaymentMethod) {
    payload.paymentMethod = paymentMethod;
    hasChanges = true;
  }
  if (billingDate !== originalBillingDate) {
    payload.billingDate = billingDate;
    hasChanges = true;
  }
  if (periodEnd && periodEnd !== originalPeriodEnd) {
    payload.periodEnd = periodEnd;
    hasChanges = true;
  }
  if (JSON.stringify(items) !== JSON.stringify(originalItems)) {
    payload.items = items;
    hasChanges = true;
  }
  if (correction.note !== undefined && nextNote !== originalNote) {
    payload.note = nextNote;
    hasChanges = true;
  }

  if (!hasChanges) {
    throw new Error('सुधार गर्न कम्तीमा एउटा विवरण परिवर्तन गर्नुहोस्।');
  }

  return {
    ...payload,
    reason: normalizedReason,
  };
}

export async function correctReceipt(
  receipt: ReceiptRecord,
  correction: ReceiptCorrection,
  reason: string,
): Promise<RepairBillV1Response> {
  const payload = buildReceiptRepairPayload(receipt, correction, reason);
  const response = await repairBillV1(receipt.id, payload);
  if (response?.success === false) {
    throw new Error('रसिद सुधार गर्न सकिएन।');
  }
  const fallbackChangedFields = Object.keys(payload).filter((key) => key !== 'reason');
  return {
    success: response?.success ?? true,
    billId: response?.billId ?? receipt.id,
    archivedBillId: response?.archivedBillId ?? null,
    changedFields: Array.isArray(response?.changedFields)
      ? response.changedFields
      : fallbackChangedFields,
    bill: response?.bill,
    archivedBill: response?.archivedBill,
  };
}

export const repairReceipt = correctReceipt;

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
