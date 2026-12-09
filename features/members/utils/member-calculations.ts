import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { FiscalYear } from '@/features/billing-rules/model/types';
import type { MemberListRecord, MemberResourceRecord } from '@/features/members/model/member';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { normalizeVehicleNumber } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';
import { getReceiptVehicleOwners } from '@/features/receipts/utils/receipt-owners';

export type MemberCounts = Record<
  'total' | 'active' | 'new' | 'inactive' | 'displaced' | 'blacklisted' | 'nonMemberBlacklisted',
  number
>;

export function isActiveMemberRecord(
  record: Pick<MemberListRecord, 'isActive' | 'status' | 'billingStatus'>,
): boolean {
  return record.isActive
    && record.billingStatus === 'ACTIVE'
    && record.status !== 'INACTIVE'
    && record.status !== 'NEW';
}

function vehicleId(receipt: ReceiptRecord): string {
  return receipt.bill.content.vehicle.id.trim();
}

function dateValue(receipt: ReceiptRecord): number {
  const timestamp = Date.parse(receipt.bill.createdAt);
  return Number.isFinite(timestamp) ? timestamp : Date.parse(receipt.billingDate) || 0;
}

function vehicleIdentityKeys(vehicleId: string, vehicleNumber: string): string[] {
  const keys: string[] = [];
  const id = vehicleId.trim().toLocaleLowerCase();
  const number = normalizeVehicleNumber(vehicleNumber);
  if (id) keys.push(`id:${id}`);
  if (number) keys.push(`number:${number}`);
  return keys;
}

export function calculateMembers(
  receipts: ReceiptRecord[],
  fiscalYears: FiscalYear[],
  selectedFiscalYearId: string,
  memberResources: MemberResourceRecord[],
  blacklistedVehicles: VehicleBlacklistRecord[],
  vehicleResources: Pick<MemberVehicleDetails, 'vehicleId' | 'vehicleNumber' | 'isDisplaced'>[] = [],
): { records: MemberListRecord[]; counts: MemberCounts } {
  const latestByVehicle = new Map<string, ReceiptRecord>();
  const firstSeenByVehicle = new Map<string, number>();
  const earliestDateByVehicle = new Map<string, string>();
  const vehiclesByYear = new Map<string, Set<string>>();
  const paidVehiclesByYear = new Map<string, Set<string>>();

  for (const receipt of receipts) {
    const id = vehicleId(receipt);
    if (!id) continue;
    const fiscalYear = receipt.bill.content.fiscalYear;
    const allInYear = vehiclesByYear.get(fiscalYear) ?? new Set<string>();
    allInYear.add(id);
    vehiclesByYear.set(fiscalYear, allInYear);
    if (receipt.status === 'PAID') {
      const paidInYear = paidVehiclesByYear.get(fiscalYear) ?? new Set<string>();
      paidInYear.add(id);
      paidVehiclesByYear.set(fiscalYear, paidInYear);
    }
    const current = latestByVehicle.get(id);
    if (!current || dateValue(receipt) > dateValue(current)) latestByVehicle.set(id, receipt);
    const firstSeen = firstSeenByVehicle.get(id);
    const currentDate = dateValue(receipt);
    if (firstSeen === undefined || currentDate < firstSeen) {
      firstSeenByVehicle.set(id, currentDate);
      earliestDateByVehicle.set(
        id,
        receipt.bill.content.periodStart || receipt.bill.content.billingDate || receipt.bill.createdAt || '',
      );
    }
  }

  const currentYearIds = vehiclesByYear.get(selectedFiscalYearId) ?? new Set<string>();
  const currentPaidIds = paidVehiclesByYear.get(selectedFiscalYearId) ?? new Set<string>();
  const selectedYear = fiscalYears.find((year) => year.id === selectedFiscalYearId);
  const previousYear = selectedYear
    ? fiscalYears
      .filter((year) => year.endDate < selectedYear.startDate)
      .sort((left, right) => right.endDate.localeCompare(left.endDate))[0]
    : undefined;
  const previousYearIds = previousYear
    ? vehiclesByYear.get(previousYear.id) ?? new Set<string>()
    : new Set<string>();

  const billingVehicleIds = new Set(latestByVehicle.keys());
  const blacklistedMemberResources = memberResources.filter((record) => record.isBlacklisted);
  const memberIdentityKeys = new Set(
    [...latestByVehicle.entries()].flatMap(([id, receipt]) => (
      vehicleIdentityKeys(id, receipt.bill.content.vehicle.vehicleNumber)
    )),
  );
  const blacklistedIdentityKeys = new Set([
    ...blacklistedVehicles.flatMap((record) => vehicleIdentityKeys(record.vehicleId, record.vehicleNumber)),
    ...blacklistedMemberResources.flatMap((record) => vehicleIdentityKeys(record.vehicleId, record.vehicleNumber)),
  ]);
  const blacklistedIds = new Set(
    [...latestByVehicle.entries()]
      .filter(([id, receipt]) => vehicleIdentityKeys(
        id,
        receipt.bill.content.vehicle.vehicleNumber,
      ).some((key) => blacklistedIdentityKeys.has(key)))
      .map(([id]) => id),
  );
  const nonMemberBlacklistedIds = new Set(
    blacklistedVehicles
      .filter((record) => !vehicleIdentityKeys(record.vehicleId, record.vehicleNumber)
        .some((key) => memberIdentityKeys.has(key)))
      .map((record) => record.vehicleId.trim() || normalizeVehicleNumber(record.vehicleNumber))
      .filter(Boolean),
  );
  const displacedIdentityKeys = new Set(
    vehicleResources
      .filter((record) => record.isDisplaced)
      .flatMap((record) => vehicleIdentityKeys(record.vehicleId, record.vehicleNumber)),
  );
  const displacedIds = new Set(
    [...latestByVehicle.entries()]
      .filter(([id, receipt]) => vehicleIdentityKeys(
        id,
        receipt.bill.content.vehicle.vehicleNumber,
      ).some((key) => displacedIdentityKeys.has(key)))
      .map(([id]) => id),
  );
  const activeIds = new Set(
    [...currentPaidIds].filter((id) => !blacklistedIds.has(id) && !displacedIds.has(id)),
  );
  const newIds = new Set([...currentYearIds].filter((id) => !previousYearIds.has(id)));
  const inactiveIds = new Set(
    [...billingVehicleIds].filter((id) => (
      !activeIds.has(id) && !displacedIds.has(id) && !blacklistedIds.has(id)
    )),
  );

  const records = [...latestByVehicle.entries()].map(([id, receipt]): MemberListRecord => {
    const content = receipt.bill.content;
    const owners = getReceiptVehicleOwners(content.vehicle.ownerName, content.vehicle.operatorName);
    const isBlacklisted = blacklistedIds.has(id);
    const isDisplaced = displacedIds.has(id);
    const isActive = activeIds.has(id);
    const isNew = newIds.has(id);
    const billingStatus = currentPaidIds.has(id)
      ? 'ACTIVE'
      : isNew
        ? 'NEW'
        : 'INACTIVE';
    const status = isBlacklisted
      ? 'BLACKLISTED'
      : isDisplaced
        ? 'DISPLACED'
        : isActive
          ? 'ACTIVE'
          : isNew
            ? 'NEW'
            : 'INACTIVE';
    return {
      vehicleId: id,
      memberNumber: '',
      vehicleNumber: content.vehicle.vehicleNumber,
      ownerName: owners.dhaniName,
      sanchalakName: owners.sanchalakName,
      sawariDhaniName: owners.dhaniName,
      ownerCount: owners.hasMultipleOwners ? 2 : 1,
      phone: content.vehicle.phone,
      email: '',
      address: content.vehicle.address,
      registrationDate: earliestDateByVehicle.get(id) ?? content.periodStart ?? content.billingDate ?? '',
      tqmsVehicleType: content.vehicle.vehicleType,
      vehicleType: content.vehicle.vehicleType,
      branchName: content.branch.name,
      branchCode: content.branch.BranchCode,
      fiscalYear: content.fiscalYear,
      fiscalYearName: receipt.fiscalYear || content.fiscalYearName,
      billingDate: content.billingDate,
      periodStart: content.periodStart,
      expiryDate: content.periodEnd,
      billNumber: receipt.receiptNumber,
      billIssuer: receipt.userName,
      paidAt: content.paidAt || receipt.bill.createdAt,
      totalAmount: content.total,
      isActive,
      isNew,
      isDisplaced,
      isBlacklisted,
      billingStatus,
      status,
    };
  });
  const branchSequences = new Map<string, number>();
  const orderedRecords = [...records].sort((left, right) => (
    left.branchCode.localeCompare(right.branchCode)
    || (firstSeenByVehicle.get(left.vehicleId) ?? 0) - (firstSeenByVehicle.get(right.vehicleId) ?? 0)
    || left.vehicleId.localeCompare(right.vehicleId)
  ));
  for (const record of orderedRecords) {
    const branchCode = record.branchCode.trim().toUpperCase() || 'MAIN';
    const sequence = (branchSequences.get(branchCode) ?? 0) + 1;
    branchSequences.set(branchCode, sequence);
    record.memberNumber = `ORG-${branchCode}-${String(sequence).padStart(4, '0')}`;
  }

  return {
    records,
    counts: {
      total: billingVehicleIds.size,
      active: activeIds.size,
      new: newIds.size,
      inactive: inactiveIds.size,
      displaced: displacedIds.size,
      blacklisted: blacklistedIds.size,
      nonMemberBlacklisted: nonMemberBlacklistedIds.size,
    },
  };
}

export function findMemberNumberForVehicle(
  receipts: ReceiptRecord[],
  vehicleIds: readonly unknown[],
  vehicleNumbers: readonly unknown[],
): string {
  const memberRecords = calculateMembers(receipts, [], '', [], []).records;
  const normalizedIds = new Set(
    vehicleIds.map((id) => String(id ?? '').trim().toLocaleLowerCase()).filter(Boolean),
  );
  const matchingById = memberRecords.find((record) => normalizedIds.has(record.vehicleId.toLocaleLowerCase()));
  if (matchingById) return matchingById.memberNumber;

  const normalizedNumbers = new Set(
    vehicleNumbers.map((number) => normalizeVehicleNumber(String(number ?? ''))).filter(Boolean),
  );
  if (normalizedNumbers.size === 0) return '';

  const latestReceiptByVehicle = new Map<string, ReceiptRecord>();
  for (const receipt of receipts) {
    const id = vehicleId(receipt);
    if (!id) continue;
    const current = latestReceiptByVehicle.get(id);
    if (!current || dateValue(receipt) > dateValue(current)) latestReceiptByVehicle.set(id, receipt);
  }

  return memberRecords
    .filter((record) => normalizedNumbers.has(normalizeVehicleNumber(record.vehicleNumber)))
    .sort((left, right) => {
      const leftReceipt = latestReceiptByVehicle.get(left.vehicleId);
      const rightReceipt = latestReceiptByVehicle.get(right.vehicleId);
      return (rightReceipt ? dateValue(rightReceipt) : 0) - (leftReceipt ? dateValue(leftReceipt) : 0);
    })[0]?.memberNumber ?? '';
}
