import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import type { MemberListRecord } from '@/features/members/model/member';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { getReceiptVehicleOwners, type ReceiptVehicleOwners } from '@/features/receipts/utils/receipt-owners';
import type { MemberTransactionRow } from '@/features/reports/types/summary-reports';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';
import { normalizeReportKey } from '@/features/reports/utils/report-format';
import { toEnglishDigits } from '@/utils/numbers';

export type MemberTransactionCandidate = {
  id: string;
  vehicleNumber: string;
  memberNumber: string;
  ownerName: string;
  phone: string;
  address: string;
  vehicleType: string;
  branchName: string;
  transactions: MemberTransactionRow[];
};

export function isReportableMemberTransactionReceipt(
  receipt: Pick<ReceiptRecord, 'billingType' | 'status'>,
): boolean {
  return receipt.billingType === 'MEMBERSHIP' && receipt.status !== 'CANCELLED';
}

function firstValue(...values: Array<string | null | undefined>): string {
  return values.find((value) => Boolean(value?.trim()))?.trim() ?? '';
}

function normalizeSearchValue(value: string): string {
  return normalizeReportKey(toEnglishDigits(value)).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

export interface MemberTransactionOwnerSources {
  receiptOwnerName?: string | null;
  receiptOperatorName?: string | null;
  memberVehicleDhaniName?: string | null;
  memberVehicleSanchalakName?: string | null;
  tqmsOwners?: unknown;
  candidateOwnerName?: string | null;
}

const PLACEHOLDER_PROFILE_VALUES = new Set(['-', '—', 'मालिकको विवरण उपलब्ध छैन']);

function cleanProfileText(value: unknown): string {
  const normalized = typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
  return PLACEHOLDER_PROFILE_VALUES.has(normalized) ? '' : normalized;
}

export function resolveMemberTransactionOwners(
  sources: MemberTransactionOwnerSources,
): ReceiptVehicleOwners {
  const receiptOwners = getReceiptVehicleOwners(
    cleanProfileText(sources.receiptOwnerName),
    cleanProfileText(sources.receiptOperatorName),
  );

  const memberVehicleOwners = getReceiptVehicleOwners(
    cleanProfileText(sources.memberVehicleDhaniName),
    cleanProfileText(sources.memberVehicleSanchalakName),
  );

  const tqmsResolved = resolveTqmsVehicleOwners(sources.tqmsOwners);
  const tqmsOwnerNames = tqmsResolved.owners
    .map((owner) => cleanProfileText(owner.Name ?? owner.name))
    .filter(Boolean);
  const tqmsOwners = getReceiptVehicleOwners(
    cleanProfileText(tqmsResolved.ownerName),
    cleanProfileText(tqmsResolved.operatorName),
  );

  if (tqmsOwnerNames.length > 2 && receiptOwners.dhaniName) {
    const receiptDhaniKey = normalizeReportKey(receiptOwners.dhaniName);
    const matchesCurrentTqmsOwner = tqmsOwnerNames.some(
      (name) => normalizeReportKey(name) === receiptDhaniKey,
    );
    if (matchesCurrentTqmsOwner && receiptOwners.hasMultipleOwners) {
      return receiptOwners;
    }
  }

  if (tqmsOwners.dhaniName) {
    return tqmsOwners;
  }
  if (memberVehicleOwners.dhaniName) {
    return memberVehicleOwners;
  }
  if (receiptOwners.dhaniName) {
    return receiptOwners;
  }

  const fallbackDhani = cleanProfileText(sources.candidateOwnerName);
  return getReceiptVehicleOwners(fallbackDhani, '');
}

export interface MemberTransactionProfileLine {
  label: string;
  value: string;
}

export interface MemberTransactionProfileEntry {
  key: string;
  lines: MemberTransactionProfileLine[];
}

export interface MemberTransactionProfileInput {
  vehicleNumber?: string | null;
  ownerName?: string | null;
  operatorName?: string | null;
  phone?: string | null;
  insuranceNumber?: string | null;
  address?: string | null;
  insuranceDate?: string | null;
  printDate?: string | null;
  vehicleType?: string | null;
  checkpassDate?: string | null;
  bluebookDate?: string | null;
  insuranceCompany?: string | null;
}

function profileFieldValue(value: string | null | undefined): string {
  return cleanProfileText(value) || '—';
}

export function buildMemberTransactionProfileEntries(
  input: MemberTransactionProfileInput,
): MemberTransactionProfileEntry[] {
  const owners = getReceiptVehicleOwners(
    cleanProfileText(input.ownerName),
    cleanProfileText(input.operatorName),
  );
  const ownerLines: MemberTransactionProfileLine[] = owners.hasMultipleOwners
    ? [
      { label: 'संचालक', value: owners.sanchalakName },
      { label: 'धनीको नाम', value: owners.dhaniName },
    ]
    : [{ label: 'धनीको नाम', value: owners.dhaniName || '—' }];

  return [
    { key: 'vehicleNumber', lines: [{ label: 'सवारी नं.', value: profileFieldValue(input.vehicleNumber) }] },
    { key: 'owner', lines: ownerLines },
    { key: 'phone', lines: [{ label: 'सम्पर्क नं.', value: profileFieldValue(input.phone) }] },
    { key: 'insuranceNumber', lines: [{ label: 'बीमा नं.', value: profileFieldValue(input.insuranceNumber) }] },
    { key: 'address', lines: [{ label: 'ठेगाना', value: profileFieldValue(input.address) }] },
    { key: 'insuranceDate', lines: [{ label: 'बीमा मिति', value: profileFieldValue(input.insuranceDate) }] },
    { key: 'printDate', lines: [{ label: 'प्रिन्ट मिति', value: profileFieldValue(input.printDate) }] },
    { key: 'vehicleType', lines: [{ label: 'सवारी प्रकार', value: profileFieldValue(input.vehicleType) }] },
    { key: 'checkpassDate', lines: [{ label: 'चेकपास मिति', value: profileFieldValue(input.checkpassDate) }] },
    { key: 'bluebookDate', lines: [{ label: 'ब्लुबुक मिति', value: profileFieldValue(input.bluebookDate) }] },
    { key: 'insuranceCompany', lines: [{ label: 'बीमा कम्पनी', value: profileFieldValue(input.insuranceCompany) }] },
  ];
}

export function buildMemberTransactionProfile(input: MemberTransactionProfileInput): Array<[string, string]> {
  return buildMemberTransactionProfileEntries(input).map((entry) => (
    entry.lines.length === 1
      ? [entry.lines[0].label, entry.lines[0].value]
      : ['', entry.lines.map((line) => `${line.label}: ${line.value}`).join('\n')]
  ));
}

export function buildMemberTransactionCandidates(
  receipts: ReceiptRecord[],
  registryVehicles: TqmsRegistryVehicle[],
  members: MemberListRecord[],
): MemberTransactionCandidate[] {
  const registryByVehicle = new Map(
    registryVehicles.map((vehicle) => [normalizeReportKey(vehicle.vehicleNumber), vehicle]),
  );
  const membersByVehicle = new Map(
    members.map((member) => [normalizeReportKey(member.vehicleNumber), member]),
  );
  const grouped = new Map<string, ReceiptRecord[]>();

  receipts
    .filter((receipt) => isReportableMemberTransactionReceipt(receipt)
      && normalizeReportKey(receipt.vehicleNumber))
    .forEach((receipt) => {
      const key = normalizeReportKey(receipt.vehicleNumber);
      const vehicleReceipts = grouped.get(key) ?? [];
      vehicleReceipts.push(receipt);
      grouped.set(key, vehicleReceipts);
    });

  return Array.from(grouped.entries()).map(([id, vehicleReceipts]) => {
    const firstReceipt = vehicleReceipts[0];
    const registry = registryByVehicle.get(id);
    const member = membersByVehicle.get(id);
    return {
      id,
      vehicleNumber: toEnglishDigits(firstValue(member?.vehicleNumber, registry?.vehicleNumber, firstReceipt.vehicleNumber)),
      memberNumber: firstValue(member?.memberNumber),
      ownerName: firstValue(member?.ownerName, registry?.vehicleOwnerName, firstReceipt.customerName),
      phone: toEnglishDigits(firstValue(member?.phone, registry?.phone, firstReceipt.customerPhone, firstReceipt.bill.content.vehicle.phone)),
      address: firstValue(member?.address, registry?.address, firstReceipt.bill.content.vehicle.address),
      vehicleType: firstValue(member?.vehicleType, registry?.vehicleType, firstReceipt.bill.content.vehicle.vehicleType),
      branchName: firstValue(member?.branchName, registry?.branch, firstReceipt.branchName),
      transactions: vehicleReceipts.map((receipt) => ({
        id: receipt.id,
        receipt,
        feeTitles: receipt.bill.content.items.map((item) => item.title).filter(Boolean).join(', ') || '—',
        phone: firstValue(receipt.customerPhone, receipt.bill.content.vehicle.phone) || '—',
        memberNumber: firstValue(member?.memberNumber) || '—',
        previousVehicleNumber: '—',
      })),
    };
  }).sort((first, second) => first.vehicleNumber.localeCompare(second.vehicleNumber, 'ne'));
}

export function searchMemberTransactionCandidates(
  candidates: MemberTransactionCandidate[],
  query: string,
): MemberTransactionCandidate[] {
  const search = normalizeSearchValue(query);
  if (!search) return [];
  return candidates.filter((candidate) => {
    const values = [
      candidate.vehicleNumber,
      candidate.memberNumber,
      candidate.ownerName,
      candidate.phone,
      candidate.address,
      candidate.vehicleType,
      candidate.branchName,
      ...candidate.transactions.flatMap(({ receipt, feeTitles }) => [
        receipt.receiptNumber,
        receipt.branchName,
        receipt.paymentMethod,
        receipt.customerName,
        feeTitles,
      ]),
    ];
    return values.some((value) => normalizeSearchValue(value).includes(search));
  });
}

export interface MemberTransactionSummaryTotals {
  amount: number;
  extra: number;
}

/** Sums visible-report transaction totals (`रकम रु.` and always-zero `जम्मा मध्ये अतिरिक्त`). */
export function summarizeMemberTransactionRows(
  rows: readonly Pick<MemberTransactionRow, 'receipt'>[],
): MemberTransactionSummaryTotals {
  return rows.reduce<MemberTransactionSummaryTotals>(
    (totals, row) => ({
      amount: totals.amount + (Number.isFinite(row.receipt.totalAmount) ? row.receipt.totalAmount : 0),
      extra: 0,
    }),
    { amount: 0, extra: 0 },
  );
}
