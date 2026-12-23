import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
import { normalizeVehicleNumber } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';
import { parseTqmsDateToGregorian } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';

export type ArrearsView = 'membership' | 'neverBilled' | 'paidExpired' | 'monthlyPaid'
  | 'insurance' | 'bluebook' | 'routePermit' | 'checkPass';

export interface ArrearsListRow {
  key: string;
  vehicleId?: string;
  vehicleNumber: string;
  vehicleType: string;
  ownerName: string;
  operatorName: string;
  phone: string;
  address?: string;
  branch: string;
  receiptId?: string;
  receiptNumber: string;
  billingDate: string;
  expiryDate: string;
  fiscalYear?: string;
  totalAmount?: number;
  overdueDays?: number;
  documentStatus?: 'valid' | 'expired' | 'unknown';
  complianceHydrated?: boolean;
  raw?: Record<string, unknown>;
  vehicle?: MemberVehicleDetails;
  receipt?: ReceiptRecord;
}

interface ArrearsListOptions {
  view: ArrearsView;
  vehicles: MemberVehicleDetails[];
  receipts: ReceiptRecord[];
  paidExpiredFeeHeadId?: string;
  paidExpiredRuleId?: string;
  monthlyFiscalYear: string;
  monthlyFeeHeadId?: string;
  monthlyRuleId?: string;
  branchFilter?: string;
}

function isDocumentView(view: ArrearsView): view is Extract<
  ArrearsView,
  'insurance' | 'bluebook' | 'routePermit' | 'checkPass'
> {
  return view === 'insurance' || view === 'bluebook' || view === 'routePermit' || view === 'checkPass';
}

export function matchesArrearsBranch(rowBranch: string, selectedBranch: string): boolean {
  if (!selectedBranch || selectedBranch === 'all') return true;
  return rowBranch.trim().toLocaleLowerCase() === selectedBranch.trim().toLocaleLowerCase();
}

function normalizedNumber(value: string): string {
  return normalizeVehicleNumber(value);
}

function identityKeys(vehicleId: string, vehicleNumber: string): string[] {
  const keys: string[] = [];
  if (vehicleId.trim()) keys.push(`id:${vehicleId.trim().toLocaleLowerCase()}`);
  const number = normalizedNumber(vehicleNumber);
  if (number) keys.push(`number:${number}`);
  return keys;
}

function receiptDate(receipt: ReceiptRecord): number {
  const date = Date.parse(receipt.bill.createdAt || receipt.billingDate);
  return Number.isFinite(date) ? date : 0;
}

function isExpired(value: string): boolean {
  if (!value) return false;
  const parsedDate = parseTqmsDateToGregorian(value) ?? (() => {
    const western = value.replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
    const parsed = new Date(western);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  })();
  if (!parsedDate) return false;
  const date = new Date(parsedDate.getFullYear(), parsedDate.getMonth(), parsedDate.getDate());
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date < today;
}

function rowFromReceipt(
  receipt: ReceiptRecord,
  vehicleById: Map<string, MemberVehicleDetails>,
  vehicleByNumber: Map<string, MemberVehicleDetails>,
): ArrearsListRow {
  const content = receipt.bill.content;
  const vehicle = vehicleById.get(content.vehicle.id.trim())
    ?? vehicleByNumber.get(normalizedNumber(content.vehicle.vehicleNumber));
  return {
    key: `${receipt.id}:${content.vehicle.id || content.vehicle.vehicleNumber}`,
    vehicleId: vehicle?.vehicleId || content.vehicle.id || '',
    vehicleNumber: vehicle?.vehicleNumber || content.vehicle.vehicleNumber,
    vehicleType: vehicle?.tqmsVehicleType || content.vehicle.vehicleType,
    ownerName: vehicle?.sawariDhaniName || content.vehicle.ownerName,
    operatorName: vehicle?.sanchalakName || content.vehicle.operatorName || '',
    phone: vehicle?.phone || content.vehicle.phone,
    address: vehicle?.address || content.vehicle.address || '',
    branch: content.branch.name || receipt.branchName || '',
    receiptId: receipt.id,
    receiptNumber: receipt.receiptNumber,
    billingDate: content.billingDate || receipt.billingDate,
    expiryDate: content.periodEnd || receipt.validUntil,
    fiscalYear: receipt.fiscalYear || content.fiscalYear || '',
    totalAmount: receipt.totalAmount,
    vehicle,
    receipt,
  };
}

function latestByVehicle(receipts: ReceiptRecord[]): ReceiptRecord[] {
  const latest = new Map<string, ReceiptRecord>();
  for (const receipt of receipts) {
    const content = receipt.bill.content;
    const keys = identityKeys(content.vehicle.id, content.vehicle.vehicleNumber);
    const key = keys[0] ?? keys[1];
    if (!key) continue;
    const previous = latest.get(key);
    if (!previous || receiptDate(receipt) > receiptDate(previous)) latest.set(key, receipt);
  }
  return [...latest.values()];
}

export function getArrearsListRows(options: ArrearsListOptions): ArrearsListRow[] {
  const view = options.view;
  const vehicleById = new Map(options.vehicles.map((vehicle) => [vehicle.vehicleId.trim(), vehicle]));
  const vehicleByNumber = new Map(options.vehicles.map((vehicle) => [normalizedNumber(vehicle.vehicleNumber), vehicle]));
  const membershipReceipts = options.receipts.filter((receipt) => {
    if (receipt.billingType !== 'MEMBERSHIP' || receipt.status !== 'PAID') return false;
    if (!options.branchFilter) return true;
    const vehicle = vehicleById.get(receipt.bill.content.vehicle.id.trim())
      ?? vehicleByNumber.get(normalizedNumber(receipt.bill.content.vehicle.vehicleNumber));
    return vehicle
      ? matchesTqmsSanghBranch(vehicle.branch, options.branchFilter)
      : matchesTqmsSanghBranch(receipt.bill.content.branch.name, options.branchFilter);
  });
  const toRow = (receipt: ReceiptRecord) => rowFromReceipt(receipt, vehicleById, vehicleByNumber);

  if (view === 'neverBilled') {
    const allPaidMembershipReceipts = options.receipts.filter(
      (receipt) => receipt.billingType === 'MEMBERSHIP' && receipt.status === 'PAID',
    );
    const billedKeys = new Set(allPaidMembershipReceipts.flatMap((receipt) => identityKeys(
      receipt.bill.content.vehicle.id,
      receipt.bill.content.vehicle.vehicleNumber,
    )));
    return options.vehicles
      .filter((vehicle) => {
        const vehicleKeys = [
          ...identityKeys(vehicle.vehicleId, vehicle.vehicleNumber),
          ...(vehicle.previousVehicleIds ?? []).flatMap((prevId) => identityKeys(prevId, '')),
          ...(vehicle.previousVehicleNumbers ?? []).flatMap((prevNum) => identityKeys('', prevNum)),
        ];
        return !vehicleKeys.some((key) => billedKeys.has(key));
      })
      .map((vehicle) => ({
        key: `vehicle:${vehicle.vehicleId}`,
        vehicleId: vehicle.vehicleId,
        vehicleNumber: vehicle.vehicleNumber,
        vehicleType: vehicle.tqmsVehicleType,
        ownerName: vehicle.sawariDhaniName,
        operatorName: vehicle.sanchalakName,
        phone: vehicle.phone,
        address: vehicle.address,
        branch: '',
        receiptNumber: '',
        billingDate: '',
        expiryDate: '',
        vehicle,
      }));
  }

  if (view === 'membership') {
    return latestByVehicle(membershipReceipts).map(toRow);
  }

  if (view === 'paidExpired') {
    const targetFeeHeadId = options.paidExpiredFeeHeadId?.trim() ?? '';
    const legacyRuleId = options.paidExpiredRuleId?.trim() ?? '';
    if (!targetFeeHeadId && !legacyRuleId) return [];
    return latestByVehicle(membershipReceipts.filter((receipt) => (
      receipt.bill.content.items.some((item) => (
        (targetFeeHeadId && String(item.feeHeadId ?? '').trim() === targetFeeHeadId)
        || (legacyRuleId && String(item.ruleId ?? '').trim() === legacyRuleId)
      ))
    )))
      .filter((receipt) => isExpired(receipt.bill.content.periodEnd || receipt.validUntil))
      .map(toRow);
  }

  if (view === 'monthlyPaid') {
    const targetFiscalYear = options.monthlyFiscalYear.trim();
    const normalizedTargetYear = normalizeFiscalYear(targetFiscalYear);
    const targetFeeHeadId = options.monthlyFeeHeadId?.trim() ?? '';
    const legacyRuleId = options.monthlyRuleId?.trim() ?? '';
    if (!targetFiscalYear || (!targetFeeHeadId && !legacyRuleId)) return [];
    return latestByVehicle(membershipReceipts.filter((receipt) => {
      const receiptYears = [
        receipt.bill.content.fiscalYear,
        receipt.bill.content.fiscalYearName,
        receipt.fiscalYear,
      ].filter((value): value is string => Boolean(value && value.trim()));
      const matchesFiscalYear = receiptYears.some((year) => {
        const trimmed = year.trim();
        return trimmed === targetFiscalYear || (normalizedTargetYear !== '' && normalizeFiscalYear(trimmed) === normalizedTargetYear);
      });
      return matchesFiscalYear
        && receipt.bill.content.items.some((item) => (
          (targetFeeHeadId && String(item.feeHeadId ?? '').trim() === targetFeeHeadId)
          || (legacyRuleId && String(item.ruleId ?? '').trim() === legacyRuleId)
        ));
    })).map(toRow);
  }

  if (!isDocumentView(view)) return [];

  const latestReceiptByKey = new Map<string, ReceiptRecord>();
  for (const membershipReceipt of latestByVehicle(membershipReceipts)) {
    const content = membershipReceipt.bill.content;
    for (const key of identityKeys(content.vehicle.id, content.vehicle.vehicleNumber)) {
      if (!latestReceiptByKey.has(key)) latestReceiptByKey.set(key, membershipReceipt);
    }
  }

  return options.vehicles.map((vehicle) => {
    const latestReceipt = identityKeys(vehicle.vehicleId, vehicle.vehicleNumber)
      .map((key) => latestReceiptByKey.get(key))
      .find(Boolean);
    return {
      key: `vehicle:${vehicle.vehicleId}`,
      vehicleId: vehicle.vehicleId,
      vehicleNumber: vehicle.vehicleNumber,
      vehicleType: vehicle.tqmsVehicleType,
      ownerName: vehicle.sawariDhaniName,
      operatorName: vehicle.sanchalakName,
      phone: vehicle.phone,
      address: vehicle.address,
      branch: latestReceipt ? (latestReceipt.bill.content.branch.name || latestReceipt.branchName || '') : '',
      receiptId: latestReceipt?.id,
      receiptNumber: latestReceipt?.receiptNumber || '',
      billingDate: latestReceipt ? (latestReceipt.bill.content.billingDate || latestReceipt.billingDate) : '',
      expiryDate: vehicle.compliance[view].expiryBs || vehicle.compliance[view].expiryAd,
      fiscalYear: latestReceipt?.fiscalYear || '',
      totalAmount: latestReceipt?.totalAmount,
      vehicle,
      ...(latestReceipt ? { receipt: latestReceipt } : {}),
    };
  });
}
