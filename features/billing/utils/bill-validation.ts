import type { BillingLine, BillingVehicle } from '../model/types';
import type { BillDetails, BillResourceContent } from '../model/bill.types';
import { normalizeBranchSlug } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { canonicalizeVehicleNumber, toAsciiDigits } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';
import {
  bikramSambatToGregorianIsoDate,
  gregorianToBikramSambat,
  parseBikramSambatDate,
} from '@/utils/nepali-calender-dates/nepali-date';

export type ExistingBillValidityLike = {
  id?: string | number;
  receiptNumber?: string;
  status?: string;
  isIgnored?: boolean;
  billingType?: string;
  vehicleId?: string | number;
  vehicleNumber?: string;
  currentVehicleNumber?: string;
  validUntil?: string;
  bill?: { content?: Partial<BillResourceContent> };
  content?: Partial<BillResourceContent>;
};

export type ValidityPeriodOverlap = {
  existingBillId: string;
  receiptNumber: string;
  existingValidUntil: string;
  attemptedPeriodEnd: string;
  itemTitle: string;
};

type ComparableDate = {
  kind: 'AD' | 'BS';
  key: string;
  display: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function normalizeComparableValidityDate(raw: string | null | undefined): ComparableDate | null {
  const cleaned = toAsciiDigits(String(raw ?? '')).trim();
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/u);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 32) return null;

  if (year >= 2050) {
    const paddedBs = `${year}-${pad2(month)}-${pad2(day)}`;
    const displayBs = `${year}/${pad2(month)}/${pad2(day)}`;
    const parsedBs = parseBikramSambatDate(paddedBs);
    if (parsedBs) {
      try {
        return {
          kind: 'AD',
          key: bikramSambatToGregorianIsoDate(parsedBs),
          display: displayBs,
        };
      } catch {
        // Fall through to BS comparison if outside AD conversion bounds.
      }
    }
    return { kind: 'BS', key: paddedBs, display: displayBs };
  }

  if (day > 31) return null;
  const isoAd = `${year}-${pad2(month)}-${pad2(day)}`;
  let display = isoAd;
  try {
    const bs = gregorianToBikramSambat(new Date(year, month - 1, day));
    display = `${bs.year}/${pad2(bs.month)}/${pad2(bs.day)}`;
  } catch {
    display = isoAd;
  }
  return { kind: 'AD', key: isoAd, display };
}

export function isPeriodicValidityItem(item: {
  frequency?: 'ONE_TIME' | 'PERIODIC' | null;
  period?: 'FISCAL_YEAR' | 'MONTH' | null;
  validity?: 'SAME_DAY' | 'END_OF_MONTH' | 'END_OF_FISCAL_YEAR' | null;
  billingMonths?: number | null;
  isManual?: boolean;
}): boolean {
  if (item.isManual) return false;
  if (item.frequency === 'ONE_TIME') return false;
  if (item.frequency === 'PERIODIC') return true;
  if (item.period === 'MONTH') return true;
  if (typeof item.billingMonths === 'number' && item.billingMonths > 0) return true;
  if (item.validity === 'END_OF_MONTH') return true;
  return false;
}

function existingBillMatchesVehicle(
  vehicle: Pick<BillingVehicle, 'tqmsVehicleId' | 'vehicleNumber'>,
  bill: ExistingBillValidityLike,
  content: Partial<BillResourceContent> | null,
): boolean {
  const newVid = String(vehicle.tqmsVehicleId ?? '').trim();
  const existVid = String(content?.vehicle?.id ?? bill.vehicleId ?? '').trim();
  if (newVid && existVid) {
    return newVid === existVid;
  }
  const newPlate = canonicalizeVehicleNumber(vehicle.vehicleNumber);
  const existingPlates = [
    content?.vehicle?.vehicleNumber,
    bill.currentVehicleNumber,
    bill.vehicleNumber,
  ]
    .map((candidate) => canonicalizeVehicleNumber(String(candidate ?? '')))
    .filter(Boolean);
  if (!newPlate || existingPlates.length === 0) return false;
  return existingPlates.includes(newPlate);
}

function pickLatestComparableDate(candidates: Array<ComparableDate | null>): ComparableDate | null {
  let latest: ComparableDate | null = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!latest || (candidate.kind === latest.kind && candidate.key > latest.key)) {
      latest = candidate;
    }
  }
  return latest;
}

function normalizeFeeHeadId(value: string | null | undefined): string {
  return String(value ?? '').trim().toLocaleLowerCase();
}

export function findValidityPeriodOverlaps(input: {
  vehicle: Pick<BillingVehicle, 'tqmsVehicleId' | 'vehicleNumber'> | null;
  details: Pick<BillDetails, 'periodStart' | 'periodEnd'> | null;
  items: readonly BillingLine[];
  existingBills?: readonly ExistingBillValidityLike[];
}): ValidityPeriodOverlap[] {
  const { vehicle, details, items, existingBills } = input;
  if (!vehicle || !details || items.length === 0 || !existingBills || existingBills.length === 0) {
    return [];
  }

  const periodicItems = items.filter(isPeriodicValidityItem);
  if (periodicItems.length === 0) return [];

  const newPeriodStart = normalizeComparableValidityDate(details.periodStart);
  const overlaps: ValidityPeriodOverlap[] = [];

  for (const bill of existingBills) {
    const status = String(bill.status ?? '').trim().toUpperCase();
    if (status === 'CANCELLED' || bill.isIgnored === true) continue;
    if (status && status !== 'PAID') continue;

    const content = bill.bill?.content ?? bill.content ?? null;
    if (!existingBillMatchesVehicle(vehicle, bill, content)) continue;

    const billingType = String(content?.billingType ?? bill.billingType ?? '').trim().toUpperCase();
    if (billingType === 'GENERAL') continue;

    const existingItems = Array.isArray(content?.items) ? content.items : [];
    const existingPeriodicItems = existingItems.filter((item) => isPeriodicValidityItem(item));
    const hasLegacyPeriodicMonths = existingItems.length > 0
      && existingPeriodicItems.length === 0
      && existingItems.every((item) => !item.frequency && !item.period && !item.validity)
      && typeof content?.billingMonths === 'number'
      && content.billingMonths > 0;
    if (existingItems.length > 0 && existingPeriodicItems.length === 0 && !hasLegacyPeriodicMonths) continue;

    const billFallbackValidUntil = pickLatestComparableDate([
      normalizeComparableValidityDate(content?.periodEnd),
      normalizeComparableValidityDate(bill.validUntil),
    ]);

    for (const newItem of periodicItems) {
      const newFeeHeadId = normalizeFeeHeadId(newItem.feeHeadId);
      let existingValidUntil: ComparableDate | null = null;

      if (existingPeriodicItems.length > 0) {
        const matchingExistingPeriodicItems = existingPeriodicItems.filter((item) => {
          const existFeeHeadId = normalizeFeeHeadId(item.feeHeadId);
          return !newFeeHeadId || !existFeeHeadId || existFeeHeadId === newFeeHeadId;
        });
        if (matchingExistingPeriodicItems.length === 0) continue;

        const itemValidUntils = matchingExistingPeriodicItems
          .map((item) => normalizeComparableValidityDate(item.validUntil))
          .filter((date): date is ComparableDate => date !== null);
        existingValidUntil = itemValidUntils.length > 0
          ? pickLatestComparableDate(itemValidUntils)
          : billFallbackValidUntil;
      } else if (hasLegacyPeriodicMonths) {
        const existingFeeHeadIds = existingItems
          .map((item) => normalizeFeeHeadId(item.feeHeadId))
          .filter(Boolean);
        if (
          newFeeHeadId
          && existingFeeHeadIds.length === existingItems.length
          && !existingFeeHeadIds.includes(newFeeHeadId)
        ) {
          continue;
        }
        existingValidUntil = billFallbackValidUntil;
      } else {
        existingValidUntil = billFallbackValidUntil;
      }

      if (!existingValidUntil) continue;

      const newPeriodEnd = normalizeComparableValidityDate(newItem.validUntil || details.periodEnd);
      if (!newPeriodEnd || newPeriodEnd.kind !== existingValidUntil.kind) continue;

      const regressesOrCovered = newPeriodEnd.key <= existingValidUntil.key;
      const overlapsRange = Boolean(
        newPeriodStart
        && newPeriodStart.kind === existingValidUntil.kind
        && newPeriodStart.key < existingValidUntil.key
        && newPeriodEnd.key > existingValidUntil.key,
      );
      if (!regressesOrCovered && !overlapsRange) continue;

      overlaps.push({
        existingBillId: String(bill.id ?? ''),
        receiptNumber: bill.receiptNumber || String(bill.id ?? ''),
        existingValidUntil: existingValidUntil.display,
        attemptedPeriodEnd: newPeriodEnd.display,
        itemTitle: newItem.title.trim() || 'आवधिक शुल्क',
      });
    }
  }

  return overlaps;
}

export function getValidityOverlapMessages(input: {
  vehicle: Pick<BillingVehicle, 'tqmsVehicleId' | 'vehicleNumber'> | null;
  details: Pick<BillDetails, 'periodStart' | 'periodEnd'> | null;
  items: readonly BillingLine[];
  existingBills?: readonly ExistingBillValidityLike[];
}): string[] {
  const overlaps = findValidityPeriodOverlaps(input);
  if (overlaps.length === 0) return [];

  const maxExisting = overlaps.reduce((best, curr) => {
    const bestDate = normalizeComparableValidityDate(best.existingValidUntil);
    const currDate = normalizeComparableValidityDate(curr.existingValidUntil);
    if (bestDate && currDate && bestDate.kind === currDate.kind && currDate.key > bestDate.key) {
      return curr;
    }
    return best;
  }, overlaps[0]);
  const receiptSuffix = maxExisting.receiptNumber ? ` (रसीद: ${maxExisting.receiptNumber})` : '';
  return [
    `यो सवारीको आवधिक म्याद पहिले नै ${maxExisting.existingValidUntil}${receiptSuffix} सम्म भुक्तानी भइसकेको छ। नयाँ आवधिक शुल्क (${maxExisting.itemTitle}) को अन्त्य मिति ${maxExisting.attemptedPeriodEnd} पहिलेको म्यादभन्दा कम वा खप्टिने हुन मिल्दैन (VALIDITY_PERIOD_OVERLAP)। एक पटक लाग्ने शुल्क (जरिवाना/नामसारी/नम्बर परिवर्तन) मात्र बिल गर्न सकिन्छ।`,
  ];
}

function collectVehicleBranchValues(vehicle: BillingVehicle): string[] {
  const values: string[] = [];
  const push = (raw: unknown) => {
    if (typeof raw === 'string' && raw.trim()) {
      values.push(raw.trim());
    } else if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (typeof entry === 'string' && entry.trim()) values.push(entry.trim());
      }
    }
  };
  push(vehicle.branch);
  const content = vehicle.resourceContent as Record<string, unknown> | undefined;
  if (content && typeof content === 'object') {
    push(content.sanghBranch);
    push(content.SanghBranch);
    push(content.sangh_branch);
    const ownersRaw = content.Owners ?? content.owners;
    if (Array.isArray(ownersRaw)) {
      for (const owner of ownersRaw) {
        if (owner && typeof owner === 'object' && !Array.isArray(owner)) {
          const rec = owner as Record<string, unknown>;
          push(rec.SanghBranch);
          push(rec.sanghBranch);
          push(rec.sangh_branch);
        }
      }
    }
  }
  return Array.from(new Set(values));
}

export function vehicleMatchesActiveTenant(
  vehicle: BillingVehicle | null | undefined,
  activeSanghBranch: string | null | undefined,
): boolean {
  const tenantBranch = (activeSanghBranch ?? '').trim();
  if (!tenantBranch) return true;
  if (!vehicle) return false;
  const tenantSlug = normalizeBranchSlug(tenantBranch);
  const tenantLower = tenantBranch.replace(/\s+/gu, ' ').toLocaleLowerCase();
  const branchValues = collectVehicleBranchValues(vehicle);
  if (branchValues.length === 0) return false;

  for (const rawBranch of branchValues) {
    const tokens = rawBranch
      .split(/[,/;]+|\s+and\s+/iu)
      .map((token) => token.trim())
      .filter(Boolean);
    for (const token of tokens) {
      const tokenLower = token.replace(/\s+/gu, ' ').toLocaleLowerCase();
      if (tokenLower === tenantLower) return true;
      if (tenantSlug && normalizeBranchSlug(token) === tenantSlug) return true;
    }
  }
  return false;
}

export function getBillValidationMessages(input: {
  vehicle: BillingVehicle | null;
  details: BillDetails | null;
  items: BillingLine[];
  activeBillingEntityIds: ReadonlySet<string>;
  subtotal: number;
  discount: number;
  isLoadingRules: boolean;
  isLoadingLinkedFeeRules: boolean;
  linkedFeeRulesError: string | null;
  isLoadingVatSettings?: boolean;
  vatSettingsError?: string | null;
  hasPeriodicBillingRule: boolean;
  billingMonths: number;
  ruleAmounts: Record<string, number>;
  isCheckingBlacklist: boolean;
  blacklistError: string | null;
  isBlacklisted: boolean;
  activeSanghBranch?: string | null;
  existingBills?: readonly ExistingBillValidityLike[];
}): string[] {
  const {
    vehicle,
    details,
    items,
    activeBillingEntityIds,
    subtotal,
    discount,
    isLoadingRules,
    isLoadingLinkedFeeRules,
    linkedFeeRulesError,
    isLoadingVatSettings = false,
    vatSettingsError = null,
    hasPeriodicBillingRule,
    billingMonths,
    ruleAmounts,
    isCheckingBlacklist,
    blacklistError,
    isBlacklisted,
    activeSanghBranch,
    existingBills,
  } = input;
  const messages: string[] = [];
  if (!vehicle) messages.push('पहिले सवारी छान्नुहोस्।');
  if (vehicle && activeSanghBranch?.trim() && !vehicleMatchesActiveTenant(vehicle, activeSanghBranch)) {
    messages.push(`यो सवारी हालको संघ शाखा (${activeSanghBranch.trim()}) मा दर्ता छैन। बिल बनाउन मिल्दैन।`);
  }
  if (vehicle && isCheckingBlacklist) messages.push('सवारीको कालोसूची अवस्था जाँच हुँदैछ।');
  if (vehicle && blacklistError) messages.push(`कालोसूची अवस्था जाँच गर्न सकिएन: ${blacklistError}`);
  if (vehicle && isBlacklisted) messages.push('यो सवारी कालोसूचीमा छ। यसका लागि बिल बनाउन मिल्दैन।');
  if (existingBills && existingBills.length > 0) {
    messages.push(...getValidityOverlapMessages({
      vehicle,
      details,
      items,
      existingBills,
    }));
  }
  if (!details?.branchId) messages.push('बिलिङ शाखा छान्नुहोस्।');
  if (!details?.branchCode.trim()) messages.push('शाखाको कोड उपलब्ध छैन। बिलिङ शाखाको विवरण जाँच्नुहोस्।');
  if (!details?.fiscalYear) messages.push('वित्तीय वर्ष छान्नुहोस्।');
  if (!details?.billingDate || !details.periodStart || !details.periodEnd) {
    messages.push('भुक्तानी मिति र बिलिङ अवधि पूरा गर्नुहोस्।');
  }

  if (details?.periodStart && details.periodEnd && details.periodStart > details.periodEnd) {
    messages.push('अवधिको सुरु मिति अन्त्य मितिभन्दा पछि हुन मिल्दैन।');
  }
  if (isLoadingRules) messages.push('बिलिङ नियम लोड हुँदैछ।');
  if (vehicle && isLoadingLinkedFeeRules) messages.push('जोडिएको शुल्क नियम लोड हुँदैछ।');
  if (vehicle && linkedFeeRulesError) messages.push(`जोडिएको शुल्क नियम लोड गर्न सकिएन: ${linkedFeeRulesError}`);
  if (isLoadingVatSettings) messages.push('VAT सेटिङ लोड हुँदैछ।');
  if (vatSettingsError) messages.push(`VAT सेटिङ लोड गर्न सकिएन: ${vatSettingsError}`);
  if (hasPeriodicBillingRule && (!Number.isInteger(billingMonths) || billingMonths < 1 || billingMonths > 12)) {
    messages.push('आवधिक बिलिङका लागि १ देखि १२ सम्मको बिलिङ महिना छान्नुहोस्।');
  }
  if (items.length === 0) {
    messages.push(details?.allowManualReceiptAmountOverride
      ? 'रसीदमा समावेश गर्न कम्तीमा एउटा शुल्क चयन गर्नुहोस् वा Manual शुल्क थप्नुहोस्।'
      : 'बिलमा कम्तीमा एउटा शुल्क थप्नुहोस्।');
  }
  if (items.some((item) => !item.title.trim())) messages.push('सबै शुल्कका लागि शीर्षक छान्नुहोस्।');
  if (items.some((item) => !item.entityId)) messages.push('सबै शुल्कका लागि Billing Entity छान्नुहोस्।');
  if (items.some((item) => item.entityId && !activeBillingEntityIds.has(item.entityId))) {
    messages.push('निष्क्रिय Billing Entity भएको शुल्कमा बिल बनाउन मिल्दैन। सक्रिय Billing Entity चयन गर्नुहोस्।');
  }
  if (items.some((item) => !Number.isFinite(item.amount) || item.amount < 0)) {
    messages.push('शुल्क रकम शून्य वा सोभन्दा बढी हुनुपर्छ।');
  }
  if (!details?.allowManualReceiptAmountOverride && items.some((item) =>
    item.isManual || (item.ruleId !== undefined && ruleAmounts[item.ruleId] !== undefined && item.amount !== ruleAmounts[item.ruleId]),
  )) {
    messages.push('चयन गरिएको शाखामा Manual Amount Override अनुमति छैन।');
  }
  const calculatedSubtotal = items.reduce((sum, item) => sum + item.amount, 0);
  if (!Number.isFinite(subtotal) || subtotal !== calculatedSubtotal) {
    messages.push('शुल्क रकम परिवर्तन भएको छ। कुल रकम पुनः जाँच गर्नुहोस्।');
  }
  if (!Number.isFinite(discount) || discount < 0 || discount > subtotal) {
    messages.push('छुट रकम कुल रकमभन्दा बढी हुन मिल्दैन।');
  }
  return messages;
}
