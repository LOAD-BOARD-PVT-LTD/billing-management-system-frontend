import type { FeeHead } from '@/features/billing-rules/model/types';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { ReceiptRecord, ReceiptStatus } from '@/features/receipts/model/receipt';
import type { ServerReportPage } from '@/features/reports/api/reports-v1.api';
import { formatTqmsDateToBs } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface ServerFeeHeadReportRowNormalized {
  receipt: ReceiptRecord;
  rowNumber: number;
  amounts: Record<string, number>;
  branchId: string;
  branchName: string;
}

export interface ServerVehicleCategoryRowNormalized {
  receipt: ReceiptRecord;
  category: string;
  vehicleType: string;
  route: string;
  routePermitExpiry: string;
  operatorName: string;
  ownerName: string;
  ownerPhone: string;
  membershipIncome: number;
  otherIncome: number;
  total: number;
  branchId: string;
  branchName: string;
}

function readText(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return fallback;
}

function readNumber(record: JsonRecord | null, keys: readonly string[], fallback = 0): number {
  if (!record) return fallback;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      const parsed = Number(val.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function normalizeServerFeeHeadItem(raw: unknown, fallbackFiscalYear = ''): FeeHead | null {
  const rec = asRecord(parseJsonIfString(raw));
  if (!rec) return null;
  const id = readText(rec, ['id', 'feeHeadId', 'fee_head_id']);
  const name = readText(rec, ['name', 'title', 'label'], id);
  if (!id || !name) return null;
  const displayOrder = readNumber(rec, ['displayOrder', 'display_order'], Number.NaN);
  const rawStatus = readText(rec, ['status'], 'ACTIVE').toUpperCase();
  return {
    id,
    name,
    fiscalYear: readText(rec, ['fiscalYear', 'fiscal_year'], fallbackFiscalYear),
    status: rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    ...(Number.isFinite(displayOrder) ? { displayOrder } : {}),
  };
}

export function extractServerConfiguredFeeHeads(
  page: ServerReportPage | null | undefined,
  fallbackFeeHeads: readonly FeeHead[] = [],
  fallbackFiscalYear = '',
): FeeHead[] {
  const raw = asRecord(page?.raw ?? null);
  const rawConfigured = Array.isArray(raw?.configuredFeeHeads)
    ? raw.configuredFeeHeads
    : Array.isArray(raw?.visibleFeeHeads)
      ? raw.visibleFeeHeads
      : [];

  const parsedServer = rawConfigured
    .map((entry) => normalizeServerFeeHeadItem(entry, fallbackFiscalYear))
    .filter((entry): entry is FeeHead => entry !== null);

  if (parsedServer.length === 0) {
    return [...fallbackFeeHeads];
  }

  const byId = new Map<string, FeeHead>();
  for (const head of parsedServer) {
    byId.set(head.id, head);
  }
  const visibleList = Array.isArray(raw?.visibleFeeHeads) ? raw.visibleFeeHeads : [];
  for (const entry of visibleList) {
    const parsed = normalizeServerFeeHeadItem(entry, fallbackFiscalYear);
    if (parsed && !byId.has(parsed.id)) {
      byId.set(parsed.id, parsed);
    }
  }

  return Array.from(byId.values()).sort((left, right) => {
    const leftOrder = left.displayOrder ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = right.displayOrder ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return left.name.localeCompare(right.name, 'ne');
  });
}

function normalizeReceiptStatus(rawStatus: string): ReceiptStatus {
  const upper = rawStatus.trim().toUpperCase();
  if (upper === 'CANCELLED' || upper === 'CANCELED' || upper === 'VOID' || upper === 'AMENDED') {
    return 'CANCELLED';
  }
  if (upper === 'PENDING' || upper === 'UNPAID') {
    return 'PENDING';
  }
  return 'PAID';
}

export function normalizeServerFeeHeadRows(
  rawRows: readonly unknown[],
  fallbackBranchName = '',
): ServerFeeHeadReportRowNormalized[] {
  const rows: ServerFeeHeadReportRowNormalized[] = [];
  rawRows.forEach((raw, index) => {
    const rec = asRecord(parseJsonIfString(raw));
    if (!rec) return;
    const receiptId = readText(rec, ['receiptId', 'billId', 'id']);
    const receiptNumber = readText(rec, ['receiptNumber', 'billNumber', 'receiptNo']);
    if (!receiptId && !receiptNumber) return;

    const branchId = readText(rec, ['branchId', 'branch_id']);
    const explicitBranchName = readText(rec, ['branchName', 'branch_name', 'branch', 'sanghBranch', 'sangh_branch']);
    const effectiveBranchName = explicitBranchName || fallbackBranchName;
    const rawStatus = readText(rec, ['status'], 'PAID');
    const normalizedStatus = normalizeReceiptStatus(rawStatus);
    const vehicleNumber = readText(rec, ['vehicleNumber', 'registrationNumber']);
    const currentVehicleNumber = readText(rec, ['currentVehicleNumber']);
    const vehicleType = readText(rec, ['vehicleType', 'tqmsVehicleType']);
    const customerName = readText(rec, ['customerName', 'ownerName', 'memberName']);
    const operatorName = readText(rec, ['operatorName']);
    const phone = readText(rec, ['phone', 'customerPhone', 'ownerPhone']);
    const address = readText(rec, ['address', 'ownerAddress']);
    const note = readText(rec, ['note', 'remarks']);
    const billingDate = readText(rec, ['billingDate', 'paymentDate']);
    const totalAmount = readNumber(rec, ['totalAmount', 'total', 'amount']);
    const rawAmounts = asRecord(parseJsonIfString(rec.amounts));
    const amounts: Record<string, number> = {};
    if (rawAmounts) {
      for (const [key, val] of Object.entries(rawAmounts)) {
        const num = typeof val === 'number' ? val : Number(val);
        if (Number.isFinite(num)) {
          amounts[key] = num;
        }
      }
    }

    const bill: SavedBill = {
      id: receiptId || receiptNumber || String(index),
      receiptNumber,
      createdAt: billingDate,
      content: {
        billingType: 'MEMBERSHIP',
        vehicle: {
          id: readText(rec, ['vehicleId'], receiptId || vehicleNumber),
          vehicleNumber,
          vehicleType,
          ownerName: customerName,
          ...(operatorName ? { operatorName } : {}),
          phone,
          address,
        },
        branch: {
          id: branchId,
          name: effectiveBranchName,
          BranchCode: '',
          address: '',
          phone: '',
          contactPerson: '',
        },
        fiscalYear: readText(rec, ['fiscalYear']),
        fiscalYearName: readText(rec, ['fiscalYear']),
        billingDate,
        periodStart: billingDate,
        periodEnd: billingDate,
        billingMonths: 0,
        items: [],
        subtotal: totalAmount,
        discount: 0,
        total: totalAmount,
        paymentMethod: readText(rec, ['paymentMethod']),
        note,
      },
    };

    const receipt: ReceiptRecord = {
      id: receiptId || receiptNumber || String(index),
      billingType: 'MEMBERSHIP',
      customerPhone: phone || undefined,
      receiptNumber,
      fiscalYear: readText(rec, ['fiscalYear']),
      vehicleNumber,
      ...(currentVehicleNumber ? { currentVehicleNumber } : {}),
      finalDigits: resolveVehicleFinalDigits(vehicleNumber, readText(rec, ['finalDigits', 'final_digits'])),
      customerName,
      organizationName: '',
      billingDate,
      paymentDate: billingDate,
      validUntil: billingDate,
      paymentMethod: readText(rec, ['paymentMethod']),
      status: normalizedStatus,
      totalAmount,
      branchName: effectiveBranchName,
      userName: '',
      bill,
      resourceContent: {
        ...(operatorName ? { vehicle: { operatorName } } : {}),
        ...(rawStatus ? { status: rawStatus } : {}),
      },
      printedCopyCount: 0,
    };

    rows.push({
      receipt,
      rowNumber: rows.length + 1,
      amounts,
      branchId,
      branchName: explicitBranchName,
    });
  });

  return rows;
}

export function normalizeServerVehicleCategoryRows(
  rawRows: readonly unknown[],
  fallbackBranchName = '',
): ServerVehicleCategoryRowNormalized[] {
  const rows: ServerVehicleCategoryRowNormalized[] = [];
  rawRows.forEach((raw, index) => {
    const rec = asRecord(parseJsonIfString(raw));
    if (!rec) return;
    const receiptId = readText(rec, ['receiptId', 'billId', 'id']);
    const receiptNumber = readText(rec, ['receiptNumber', 'billNumber', 'receiptNo']);
    if (!receiptId && !receiptNumber) return;

    const branchId = readText(rec, ['branchId', 'branch_id']);
    const explicitBranchName = readText(rec, ['branchName', 'branch', 'sanghBranch']);
    const effectiveBranchName = explicitBranchName || fallbackBranchName;
    const vehicleNumber = readText(rec, ['vehicleNumber', 'registrationNumber']);
    const currentVehicleNumber = readText(rec, ['currentVehicleNumber']);
    const vehicleType = readText(rec, ['vehicleType', 'tqmsVehicleType'], '—');
    const category = readText(rec, ['category', 'billingCategory'], 'वर्ग उपलब्ध छैन');
    const routePermitObj = asRecord(parseJsonIfString(rec.routePermit ?? rec.route_permit))
      ?? asRecord(parseJsonIfString(asRecord(parseJsonIfString(rec.compliance ?? rec.Compliance))?.routePermit))
      ?? asRecord(parseJsonIfString(asRecord(parseJsonIfString(rec.compliance ?? rec.Compliance))?.RoutePermit));
    const route = readText(rec, ['route', 'routeName', 'route_name'])
      || readText(routePermitObj, ['route', 'Route', 'routeName', 'RouteName'])
      || '—';
    const rawExpiryBs = readText(rec, ['routePermitExpiryBs', 'route_permit_expiry_bs'])
      || readText(routePermitObj, ['ExpiryBs', 'expiryBs', 'expiry_bs']);
    const rawExpiryAd = readText(rec, ['routePermitExpiry', 'route_permit_expiry', 'routePermitExpiryAd', 'route_permit_expiry_ad'])
      || readText(routePermitObj, ['ExpiryAd', 'expiryAd', 'expiry_ad', 'expiryDate', 'ExpiryDate', 'validUntil', 'ValidUntil']);
    const routePermitExpiry = rawExpiryBs || rawExpiryAd
      ? formatTqmsDateToBs(rawExpiryBs || rawExpiryAd, rawExpiryAd || rawExpiryBs, {
          fallback: rawExpiryBs || rawExpiryAd,
        })
      : '—';
    const ownerName = readText(rec, ['ownerName', 'customerName'], '—');
    const operatorName = readText(rec, ['operatorName']);
    const ownerPhone = readText(rec, ['ownerPhone', 'phone', 'customerPhone', 'owner_phone', 'customer_phone'], '—');
    const note = readText(rec, ['note', 'remarks']);
    const membershipIncome = readNumber(rec, ['membershipIncome']);
    const otherIncome = readNumber(rec, ['otherIncome']);
    const total = readNumber(rec, ['total', 'totalAmount'], membershipIncome + otherIncome);
    const billingMonths = readNumber(rec, ['periodMonths', 'billingMonths'], 0);
    const paymentMethod = readText(rec, ['paymentMethod']);
    const billingDate = readText(rec, ['billingDate', 'paymentDate']);
    const periodStart = readText(rec, ['periodStart', 'fromDate'], billingDate);
    const periodEnd = readText(rec, ['periodEnd', 'toDate'], billingDate);

    const bill: SavedBill = {
      id: receiptId || receiptNumber || String(index),
      receiptNumber,
      createdAt: billingDate,
      content: {
        billingType: 'MEMBERSHIP',
        vehicle: {
          id: readText(rec, ['vehicleId'], receiptId || vehicleNumber),
          vehicleNumber,
          vehicleType: vehicleType === '—' ? '' : vehicleType,
          ownerName: ownerName === '—' ? '' : ownerName,
          ...(operatorName ? { operatorName } : {}),
          ...(route !== '—' ? { route } : {}),
          phone: ownerPhone === '—' ? '' : ownerPhone,
          address: '',
        },
        branch: {
          id: branchId,
          name: effectiveBranchName,
          BranchCode: '',
          address: '',
          phone: '',
          contactPerson: '',
        },
        fiscalYear: readText(rec, ['fiscalYear']),
        fiscalYearName: readText(rec, ['fiscalYear']),
        billingDate,
        periodStart,
        periodEnd,
        billingMonths,
        items: [],
        subtotal: total,
        discount: 0,
        total,
        paymentMethod,
        note,
      },
    };

    const receipt: ReceiptRecord = {
      id: receiptId || receiptNumber || String(index),
      billingType: 'MEMBERSHIP',
      customerPhone: ownerPhone === '—' ? undefined : ownerPhone,
      receiptNumber,
      fiscalYear: readText(rec, ['fiscalYear']),
      vehicleNumber,
      ...(currentVehicleNumber ? { currentVehicleNumber } : {}),
      finalDigits: resolveVehicleFinalDigits(vehicleNumber, readText(rec, ['finalDigits', 'final_digits'])),
      customerName: ownerName === '—' ? '' : ownerName,
      organizationName: '',
      billingDate,
      paymentDate: billingDate,
      validUntil: periodEnd,
      paymentMethod,
      status: 'PAID',
      totalAmount: total,
      branchName: effectiveBranchName,
      userName: '',
      bill,
      printedCopyCount: 0,
    };

    rows.push({
      receipt,
      category,
      vehicleType,
      route,
      routePermitExpiry,
      operatorName,
      ownerName,
      ownerPhone,
      membershipIncome,
      otherIncome,
      total,
      branchId,
      branchName: explicitBranchName,
    });
  });

  return rows;
}
