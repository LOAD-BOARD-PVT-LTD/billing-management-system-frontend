import type { QueryClient } from '@tanstack/react-query';

import { fetchBranches } from '@/features/administration/branches/api/branches.api';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { billingRulesApi } from '@/features/billing-rules/api/billingRulesApi';
import type { BillingRuleConfig } from '@/features/billing-rules/model/types';
import type { GroupedSettingsDocument } from '@/features/settings/api/grouped-settings.api';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { fetchMembersProjectedList } from '@/features/members/api/members-projected.api';
import type { MemberListRecord } from '@/features/members/model/member';
import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import { fetchBillsList } from '@/features/receipts/api/bills-list.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { normalizeReceiptApiSearchQuery } from '@/features/receipts/utils/receipt-search';
import { formatReceiptNumberWithFiscalYear } from '@/lib/receipts/receipt-number-display';
import {
  searchMemberTransactionVehicles,
  type ServerMemberTransactionVehicleMatch,
} from '@/features/reports/api/reports-v1.api';
import {
  fetchVehicleOwnersList,
  type VehicleOwnerProjectedGroup,
} from '@/features/vehicle/api/vehicles-projected.api';
import { fetchVehicleTypes } from '@/features/vehicle/type/api/vehicle-type.api';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { endpoints } from '@/lib/api/endpoints';
import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import { searchResourceFast } from '@/lib/api/stream-resource';
import { toEnglishDigits } from '@/utils/numbers';

export type MemberSearchResult = {
  id: string;
  name: string;
  membershipNumber: string;
  vehicleNumber: string;
  status: string;
  registrationDateBs: string;
  registrationFiscalYear: string;
  phone?: string;
  branch?: string;
};

export type BillingRuleSearchResult = {
  id: string;
  ruleName: string;
  ruleType: string;
  fiscalYear: string;
  isActive: boolean;
  effectiveDateBs: string;
  effectiveDateFiscalYear: string;
  effectiveDate: string | null;
};

export type ReceiptSearchResult = {
  id: string;
  receiptNumber: string | null;
  fiscalYear: string | null;
  vehicleNumber: string;
  status: string;
  totalAmount: number | null;
  memberName: string | null;
  membershipNumber: string | null;
  dueDate: string | null;
  dueDateBs: string | null;
  dueDateFiscalYear: string | null;
};

export type OwnerSearchResult = {
  key: string;
  name: string;
  phone: string;
  identityNumber: string;
  address: string;
  vehicles: string[];
};

export type BranchSearchResult = {
  id: string;
  name: string;
  code: string;
  phone: string;
  address: string;
  status: string;
};

export type VehicleTypeSearchResult = {
  id: string;
  category: string;
  vehicleTypes: string[];
};

export type PageSearchResult = {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  keywords: readonly string[];
};

export type GlobalSearchResults = {
  members: MemberSearchResult[];
  billingRules: BillingRuleSearchResult[];
  receipts: ReceiptSearchResult[];
  owners: OwnerSearchResult[];
  branches: BranchSearchResult[];
  vehicleTypes: VehicleTypeSearchResult[];
  pages: PageSearchResult[];
};

const MAX_RESULTS_PER_GROUP = 8;

const GLOBAL_PAGE_CATALOG: readonly PageSearchResult[] = [
  {
    id: 'billing-new',
    title: 'सदस्यता बिलिङ (Billing New)',
    subtitle: 'नयाँ सदस्यता तथा नवीकरण रसिद बनाउनुहोस्',
    href: '/dashboard/billing-new',
    keywords: ['billing', 'new bill', 'membership', 'सदस्यता बिलिङ', 'बिलिङ'],
  },
  {
    id: 'billing-general',
    title: 'सामान्य बिलिङ (General Billing)',
    subtitle: 'गैर-सदस्य तथा सामान्य रसिद बनाउनुहोस्',
    href: '/dashboard/billing-general',
    keywords: ['general billing', 'सामान्य बिलिङ'],
  },
  {
    id: 'receipts',
    title: 'रसीदहरू (Receipts)',
    subtitle: 'सबै जारी रसिद र बिल नम्बर खोज्नुहोस्',
    href: '/dashboard/receipts',
    keywords: ['receipt', 'receipts', 'bill', 'rasid', 'रसीद', 'रसिद', 'बिल'],
  },
  {
    id: 'members',
    title: 'सदस्यहरू (Members)',
    subtitle: 'सदस्य नम्बर, सवारी र सदस्यता स्थिति हेर्नुहोस्',
    href: '/dashboard/members',
    keywords: ['member', 'members', 'sadasya', 'सदस्य', 'सदस्यहरू'],
  },
  {
    id: 'vehicle-blacklist',
    title: 'सवारी कालोसूची (Vehicle Blacklist)',
    subtitle: 'कालोसूचीमा रहेका सवारी व्यवस्थापन',
    href: '/dashboard/vehicle-blacklist',
    keywords: ['blacklist', 'blacklisted', 'कालोसूची'],
  },
  {
    id: 'unpaid-list',
    title: 'बक्यौता / म्याद (Unpaid / Arrears)',
    subtitle: 'म्याद सकिएका वा बाँकी शुल्क सूची',
    href: '/dashboard/unpaid-list',
    keywords: ['unpaid', 'arrears', 'bakyauda', 'बक्यौता', 'म्याद'],
  },
  {
    id: 'tqms-member-registry',
    title: 'TQMS सदस्य सूची',
    subtitle: 'TQMS मा दर्ता भएका सवारी विवरण',
    href: '/dashboard/tqms-member-registry',
    keywords: ['tqms', 'registry', 'tqms सदस्य'],
  },
  {
    id: 'tqms-owner-directory',
    title: 'सवारी धनी विवरण (Owner Directory)',
    subtitle: 'सवारी धनीको नाम, फोन र ठेगाना खोज्नुहोस्',
    href: '/dashboard/tqms-owner-directory',
    keywords: ['owner', 'owners', 'dhani', 'सवारी धनी', 'धनी'],
  },
  {
    id: 'income-report',
    title: 'आम्दानी रिपोर्ट (Income Report)',
    subtitle: 'दैनिक तथा शाखागत आम्दानी विवरण',
    href: '/dashboard/income-report',
    keywords: ['income', 'amdani', 'report', 'आम्दानी', 'रिपोर्ट'],
  },
  {
    id: 'member-transaction-report',
    title: 'सदस्यता तथा कारोबार रिपोर्ट',
    subtitle: 'सवारी अनुसार सदस्यता र कारोबार इतिहास',
    href: '/dashboard/member-transaction-report',
    keywords: ['transaction', 'member transaction', 'कारोबार', 'सदस्यता रिपोर्ट'],
  },
  {
    id: 'mahasang-report',
    title: 'महासंघ रिपोर्ट (Mahasang Report)',
    subtitle: 'महासंघ प्रतिवेदन तथा निर्यात',
    href: '/dashboard/mahasang-report',
    keywords: ['mahasang', 'महासंघ'],
  },
  {
    id: 'billing-rules',
    title: 'बिलिङ नियमहरू (Billing Rules)',
    subtitle: 'शुल्क शीर्षक र वार्षिक दर सेटिङ',
    href: '/dashboard/billing-rules',
    keywords: ['billing rule', 'fee head', 'नियम', 'शुल्क शीर्षक'],
  },
  {
    id: 'billing-entities',
    title: 'बिलिङ इकाइहरू (Billing Entities)',
    subtitle: 'संस्था र बिलिङ इकाइ व्यवस्थापन',
    href: '/dashboard/billing-entities',
    keywords: ['entity', 'entities', 'बिलिङ इकाइ'],
  },
  {
    id: 'branches',
    title: 'शाखाहरू (Branches)',
    subtitle: 'शाखा कार्यालय र कोड व्यवस्थापन',
    href: '/dashboard/branches',
    keywords: ['branch', 'branches', 'sakha', 'शाखा'],
  },
  {
    id: 'vehicle-types',
    title: 'सवारी प्रकार (Vehicle Types)',
    subtitle: 'बिलिङ सवारी श्रेणी र TQMS म्यापिङ',
    href: '/dashboard/vehicle-types',
    keywords: ['vehicle type', 'category', 'सवारी प्रकार', 'श्रेणी'],
  },
  {
    id: 'users',
    title: 'प्रयोगकर्ताहरू (Users)',
    subtitle: 'प्रयोगकर्ता, भूमिका र अनुमति व्यवस्थापन',
    href: '/dashboard/users',
    keywords: ['user', 'users', 'permission', 'प्रयोगकर्ता'],
  },
  {
    id: 'settings',
    title: 'सेटिङ्स (Settings)',
    subtitle: 'VAT, रसिद, TQMS र SMS सेटिङ',
    href: '/dashboard/settings',
    keywords: ['setting', 'settings', 'sms', 'vat', 'सेटिङ'],
  },
];

export function normalizeSearchQuery(value: string): string {
  return toEnglishDigits(value).trim().toLocaleLowerCase();
}

export function matchesSearchQuery(
  fields: readonly (string | number | null | undefined)[],
  query: string,
): boolean {
  const normalized = normalizeSearchQuery(query);
  if (!normalized) return false;

  const haystack = normalizeSearchQuery(
    fields
      .filter((value) => value !== undefined && value !== null && value !== '')
      .join(' '),
  );
  return haystack.includes(normalized);
}

export function mapMemberVehicleMatchesToSearchResults(
  matches: readonly ServerMemberTransactionVehicleMatch[],
  limit = MAX_RESULTS_PER_GROUP,
): MemberSearchResult[] {
  return matches.slice(0, limit).map((match, index) => ({
    id: match.vehicleId || match.vehicleNumber || `vehicle-${index + 1}`,
    name: match.ownerName || match.operatorName || match.vehicleNumber || '—',
    membershipNumber: match.vehicleId || match.vehicleNumber,
    vehicleNumber: match.vehicleNumber,
    status: match.status || 'ACTIVE',
    registrationDateBs: '',
    registrationFiscalYear: match.branch,
    ...(match.branch ? { branch: match.branch } : {}),
  }));
}

function mapProjectedMemberToSearchResult(member: MemberListRecord): MemberSearchResult {
  const membershipNumber =
    (member.memberNumber && member.memberNumber !== '—' ? member.memberNumber : '')
    || member.vehicleId
    || member.vehicleNumber;
  return {
    id: member.vehicleId || membershipNumber || member.vehicleNumber,
    name: member.ownerName && member.ownerName !== '—'
      ? member.ownerName
      : (member.sanchalakName || member.vehicleNumber || '—'),
    membershipNumber,
    vehicleNumber: member.vehicleNumber,
    status: member.status || 'ACTIVE',
    registrationDateBs: member.registrationDate || '',
    registrationFiscalYear: member.fiscalYearName || member.fiscalYear || member.branchName || '',
    ...(member.phone ? { phone: member.phone } : {}),
    ...(member.branchName ? { branch: member.branchName } : {}),
  };
}

function mapVehicleResourceRowToMemberSearchResult(
  row: unknown,
  index: number,
): MemberSearchResult | null {
  const root = asRecord(parseJsonIfString(row));
  if (!root) return null;
  const inner = asRecord(parseJsonIfString(root.inner_content ?? root.innerContent)) ?? root;
  const vehicleId = String(inner.VehicleId ?? inner.vehicleId ?? root.id ?? '').trim();
  const vehicleNumber = String(inner.VehicleNumber ?? inner.vehicleNumber ?? '').trim();
  if (!vehicleId && !vehicleNumber) return null;

  const rawOwners = Array.isArray(inner.Owners ?? inner.owners)
    ? ((inner.Owners ?? inner.owners) as unknown[])
    : [];
  const ownerRecords = rawOwners
    .map((entry) => asRecord(entry))
    .filter((entry): entry is Record<string, unknown> => entry !== null);
  const primaryOwner = ownerRecords[1] ?? ownerRecords[0];
  const ownerName = String(
    primaryOwner?.Name ?? primaryOwner?.name ?? ownerRecords[0]?.Name ?? ownerRecords[0]?.name ?? '',
  ).trim();
  const phone = String(ownerRecords[0]?.Phone ?? ownerRecords[0]?.phone ?? '').trim();
  const branch = String(ownerRecords[0]?.SanghBranch ?? ownerRecords[0]?.sanghBranch ?? '').trim();
  const isBlacklisted = Boolean(inner.isBlacklisted ?? inner.blacklisted)
    || String(inner.status ?? '').trim().toUpperCase() === 'BLACKLISTED';
  const isDisplaced = Boolean(inner.isDisplaced ?? inner.displaced);

  return {
    id: vehicleId || vehicleNumber || `vehicle-resource-${index + 1}`,
    name: ownerName || vehicleNumber || '—',
    membershipNumber: vehicleId || vehicleNumber,
    vehicleNumber,
    status: isBlacklisted ? 'BLACKLISTED' : isDisplaced ? 'DISPLACED' : 'ACTIVE',
    registrationDateBs: '',
    registrationFiscalYear: branch,
    ...(phone ? { phone } : {}),
    ...(branch ? { branch } : {}),
  };
}

function deduplicateMemberResults(
  candidates: readonly MemberSearchResult[],
  limit = MAX_RESULTS_PER_GROUP,
): MemberSearchResult[] {
  const seen = new Set<string>();
  const results: MemberSearchResult[] = [];
  for (const item of candidates) {
    const vehicleKey = normalizeSearchQuery(item.vehicleNumber);
    const key = vehicleKey
      ? `v:${vehicleKey}`
      : `m:${normalizeSearchQuery(item.membershipNumber)}|${normalizeSearchQuery(item.id)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(item);
    if (results.length >= limit) break;
  }
  return results;
}

export function filterCachedVehiclesForSearch(
  vehicles: readonly MemberVehicleDetails[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): MemberSearchResult[] {
  if (!normalizeSearchQuery(query)) return [];

  const matched: MemberSearchResult[] = [];
  for (const vehicle of vehicles) {
    if (!matchesSearchQuery([
      vehicle.vehicleId,
      vehicle.vehicleNumber,
      vehicle.sawariDhaniName,
      vehicle.sanchalakName,
      vehicle.phone,
      vehicle.branch,
      ...(vehicle.previousVehicleNumbers ?? []),
    ], query)) {
      continue;
    }

    matched.push({
      id: vehicle.vehicleId || vehicle.vehicleNumber,
      name: vehicle.sawariDhaniName || vehicle.sanchalakName || vehicle.vehicleNumber || '—',
      membershipNumber: vehicle.vehicleId || vehicle.vehicleNumber,
      vehicleNumber: vehicle.vehicleNumber,
      status: vehicle.isDisplaced ? 'INACTIVE' : 'ACTIVE',
      registrationDateBs: '',
      registrationFiscalYear: vehicle.branch,
      ...(vehicle.phone ? { phone: vehicle.phone } : {}),
      ...(vehicle.branch ? { branch: vehicle.branch } : {}),
    });
    if (matched.length >= limit) break;
  }
  return matched;
}

export function filterBillingRulesForSearch(
  config: BillingRuleConfig | undefined,
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): BillingRuleSearchResult[] {
  if (!normalizeSearchQuery(query) || !config) return [];

  const feeHeadById = new Map(config.feeHeads.map((head) => [head.id, head.name]));
  const matched: BillingRuleSearchResult[] = [];

  for (const rule of config.rules) {
    const feeHeadName = feeHeadById.get(rule.feeHeadId) ?? `Fee Head #${rule.feeHeadId}`;
    if (!matchesSearchQuery([
      rule.id,
      feeHeadName,
      rule.fiscalYear,
      rule.scope,
      rule.frequency,
      rule.validity,
      rule.meetingReference ?? '',
    ], query)) {
      continue;
    }

    matched.push({
      id: rule.id,
      ruleName: feeHeadName,
      ruleType: rule.scope,
      fiscalYear: rule.fiscalYear,
      isActive: rule.status === 'ACTIVE',
      effectiveDateBs: rule.effectiveDate ?? '',
      effectiveDateFiscalYear: rule.fiscalYear,
      effectiveDate: rule.effectiveDate ?? null,
    });
    if (matched.length >= limit) break;
  }

  return matched;
}

export function filterBranchesForSearch(
  branches: readonly BranchRecord[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): BranchSearchResult[] {
  if (!normalizeSearchQuery(query)) return [];

  const matched: BranchSearchResult[] = [];
  for (const branch of branches) {
    if (!matchesSearchQuery([
      branch.id,
      branch.name,
      branch.code,
      branch.phone,
      branch.address,
      branch.contactPerson,
    ], query)) {
      continue;
    }

    matched.push({
      id: branch.id,
      name: branch.name,
      code: branch.code,
      phone: branch.phone,
      address: branch.address,
      status: branch.status,
    });
    if (matched.length >= limit) break;
  }
  return matched;
}

export function filterVehicleTypesForSearch(
  vehicleTypes: readonly VehicleTypeRecord[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): VehicleTypeSearchResult[] {
  if (!normalizeSearchQuery(query)) return [];

  const matched: VehicleTypeSearchResult[] = [];
  for (const category of vehicleTypes) {
    if (!matchesSearchQuery([
      category.id,
      category.category,
      ...category.vehicleTypes,
    ], query)) {
      continue;
    }

    matched.push({
      id: category.id,
      category: category.category,
      vehicleTypes: category.vehicleTypes,
    });
    if (matched.length >= limit) break;
  }
  return matched;
}

export function searchQuickNavigationPages(
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): PageSearchResult[] {
  if (!normalizeSearchQuery(query)) return [];

  const matched: PageSearchResult[] = [];
  for (const page of GLOBAL_PAGE_CATALOG) {
    if (!matchesSearchQuery([page.title, page.subtitle, page.href, ...page.keywords], query)) {
      continue;
    }
    matched.push(page);
    if (matched.length >= limit) break;
  }
  return matched;
}

function mapOwnerGroupToSearchResult(owner: VehicleOwnerProjectedGroup): OwnerSearchResult {
  return {
    key: owner.key,
    name: owner.name,
    phone: owner.phone,
    identityNumber: owner.identityNumber,
    address: owner.address,
    vehicles: owner.vehicles
      .map((vehicle) => vehicle.vehicleNumber || vehicle.vehicleId)
      .filter(Boolean),
  };
}

function mapReceiptRecordToSearchResult(receipt: ReceiptRecord): ReceiptSearchResult {
  const vehicle = receipt.bill?.content?.vehicle;
  return {
    id: receipt.id,
    receiptNumber: receipt.receiptNumber,
    fiscalYear: receipt.fiscalYear,
    vehicleNumber: receipt.vehicleNumber,
    status: receipt.status,
    totalAmount: receipt.totalAmount,
    memberName: receipt.customerName || vehicle?.ownerName || null,
    membershipNumber: receipt.memberNumber || vehicle?.id || receipt.vehicleNumber || null,
    dueDate: receipt.validUntil || null,
    dueDateBs: receipt.validUntil || null,
    dueDateFiscalYear: receipt.fiscalYear,
  };
}

export function filterReceiptsForSearch(
  receipts: readonly ReceiptRecord[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): ReceiptSearchResult[] {
  const effectiveQuery = normalizeReceiptApiSearchQuery(query) || query;
  if (!normalizeSearchQuery(effectiveQuery)) return [];

  const matched: ReceiptSearchResult[] = [];
  for (const receipt of receipts) {
    const vehicle = receipt.bill?.content?.vehicle;
    const fyFormatted = receipt.receiptNumber
      ? formatReceiptNumberWithFiscalYear(receipt.receiptNumber, receipt.fiscalYear)
      : '';
    const fyPrefixed = receipt.receiptNumber && receipt.fiscalYear
      ? `${receipt.fiscalYear}-${receipt.receiptNumber}`
      : '';
    if (!matchesSearchQuery([
      receipt.id,
      receipt.receiptNumber,
      fyFormatted,
      fyPrefixed,
      receipt.memberNumber,
      receipt.vehicleNumber,
      receipt.currentVehicleNumber ?? '',
      ...(receipt.linkedVehicleNumbers ?? []),
      receipt.customerName,
      receipt.customerPhone,
      vehicle?.id ?? '',
      vehicle?.ownerName ?? '',
      vehicle?.operatorName ?? '',
      receipt.branchName,
      receipt.paymentMethod,
      receipt.fiscalYear,
    ], effectiveQuery)) {
      continue;
    }

    matched.push(mapReceiptRecordToSearchResult(receipt));
    if (matched.length >= limit) break;
  }

  return matched;
}

async function searchBackendMembers(
  query: string,
  signal?: AbortSignal,
): Promise<MemberSearchResult[]> {
  const normalized = toEnglishDigits(query).trim();
  if (!normalized) return [];

  const lookups: Promise<MemberSearchResult[]>[] = [
    fetchMembersProjectedList({
      search: normalized,
      page: 1,
      pageSize: MAX_RESULTS_PER_GROUP,
    }, signal).then((page) => (page?.rows ?? []).map(mapProjectedMemberToSearchResult)),
    searchMemberTransactionVehicles(normalized, signal).then((matches) => (
      matches.length > 0 ? mapMemberVehicleMatchesToSearchResults(matches) : []
    )),
  ];

  if (/^\d{1,12}$/u.test(normalized)) {
    lookups.push(
      searchResourceFast(endpoints.resources.vehicle, {
        field: 'VehicleId',
        value: normalized,
        limit: MAX_RESULTS_PER_GROUP,
        signal,
      }).then((rows) => rows
        .map((row, index) => mapVehicleResourceRowToMemberSearchResult(row, index))
        .filter((item): item is MemberSearchResult => item !== null)),
    );
  }

  const settled = await Promise.allSettled(lookups);
  const combined: MemberSearchResult[] = [];
  let hasFulfilled = false;
  let firstError: unknown;

  for (const item of settled) {
    if (item.status === 'fulfilled') {
      hasFulfilled = true;
      combined.push(...item.value);
    } else if (firstError === undefined) {
      firstError = item.reason;
    }
  }

  if (!hasFulfilled && firstError !== undefined) {
    throw firstError;
  }

  return deduplicateMemberResults(combined, MAX_RESULTS_PER_GROUP);
}

async function searchBackendReceiptsTargeted(
  query: string,
  signal?: AbortSignal,
): Promise<ReceiptSearchResult[]> {
  const normalized = normalizeReceiptApiSearchQuery(query) || toEnglishDigits(query).trim();
  if (!normalized) return [];

  const projectedBillsPromise = fetchBillsList({
    search: normalized,
    page: 1,
    pageSize: MAX_RESULTS_PER_GROUP,
    includeFilterOptions: false,
  }, signal);

  const rawResourcePromises: Promise<unknown[]>[] = [
    searchResourceFast(endpoints.resources.bill, {
      field: 'vehicleNumber',
      value: normalized,
      limit: MAX_RESULTS_PER_GROUP,
      signal,
    }),
    searchResourceFast(endpoints.resources.bill, {
      field: 'receiptNumber',
      value: normalized,
      limit: MAX_RESULTS_PER_GROUP,
      signal,
    }),
  ];

  const [projectedResult, ...rawSettled] = await Promise.allSettled([
    projectedBillsPromise,
    ...rawResourcePromises,
  ]);

  const parsedById = new Map<string, ReceiptRecord>();
  let hasFulfilled = false;
  let firstError: unknown;

  if (projectedResult.status === 'fulfilled') {
    hasFulfilled = true;
    for (const receipt of projectedResult.value?.rows ?? []) {
      if (!parsedById.has(receipt.id)) {
        parsedById.set(receipt.id, receipt);
      }
    }
  } else {
    firstError = projectedResult.reason;
  }

  for (const item of rawSettled) {
    if (item.status === 'fulfilled') {
      hasFulfilled = true;
      for (const row of item.value as unknown[]) {
        try {
          const receipt = parseBillResource(row);
          if (!parsedById.has(receipt.id)) {
            parsedById.set(receipt.id, receipt);
          }
        } catch {
          // Skip malformed partial rows from search matches.
        }
      }
    } else if (firstError === undefined) {
      firstError = item.reason;
    }
  }

  if (!hasFulfilled && firstError !== undefined) {
    throw firstError;
  }

  const allReceipts = Array.from(parsedById.values());
  const filtered = filterReceiptsForSearch(allReceipts, normalized, MAX_RESULTS_PER_GROUP);
  if (filtered.length > 0) return filtered;
  return allReceipts.slice(0, MAX_RESULTS_PER_GROUP).map(mapReceiptRecordToSearchResult);
}

export async function executeGlobalSearch(
  query: string,
  {
    signal,
    canReadReceipts = true,
    canAccessPage,
    branches,
    groupedSettings,
  }: {
    queryClient?: QueryClient;
    signal?: AbortSignal;
    canReadReceipts?: boolean;
    canAccessPage?: (href: string) => boolean;
    branches?: Awaited<ReturnType<typeof fetchBranches>>;
    groupedSettings?: GroupedSettingsDocument | null;
  },
): Promise<GlobalSearchResults> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {
      members: [],
      billingRules: [],
      receipts: [],
      owners: [],
      branches: [],
      vehicleTypes: [],
      pages: [],
    };
  }

  const backendQuery = toEnglishDigits(trimmed);
  const allowBillingRules = canAccessPage ? canAccessPage('/dashboard/billing-rules') : true;
  const allowBranches = canAccessPage ? canAccessPage('/dashboard/branches') : true;
  const allowVehicleTypes = canAccessPage ? canAccessPage('/dashboard/vehicle-types') : true;

  const [
    membersResult,
    rulesResult,
    receiptsResult,
    ownersResult,
    branchesResult,
    vehicleTypesResult,
  ] = await Promise.allSettled([
    searchBackendMembers(backendQuery, signal),
    allowBillingRules
      ? billingRulesApi.list({ groupedSettings }).then((doc) => filterBillingRulesForSearch(doc.config, trimmed))
      : Promise.resolve([]),
    canReadReceipts ? searchBackendReceiptsTargeted(backendQuery, signal) : Promise.resolve([]),
    fetchVehicleOwnersList({
      search: backendQuery,
      page: 1,
      pageSize: MAX_RESULTS_PER_GROUP,
    }, signal).then((page) => (page?.rows ?? []).slice(0, MAX_RESULTS_PER_GROUP).map(mapOwnerGroupToSearchResult)),
    allowBranches
      ? (branches
          ? Promise.resolve(filterBranchesForSearch(branches, trimmed))
          : fetchBranches().then((loadedBranches) => filterBranchesForSearch(loadedBranches, trimmed)))
      : Promise.resolve([]),
    allowVehicleTypes
      ? fetchVehicleTypes().then((types) => filterVehicleTypesForSearch(types, trimmed))
      : Promise.resolve([]),
  ]);

  if (
    membersResult.status === 'rejected'
    && (!allowBillingRules || rulesResult.status === 'rejected')
    && (!canReadReceipts || receiptsResult.status === 'rejected')
    && ownersResult.status === 'rejected'
    && (!allowBranches || branchesResult.status === 'rejected')
    && (!allowVehicleTypes || vehicleTypesResult.status === 'rejected')
  ) {
    throw membersResult.reason instanceof Error
      ? membersResult.reason
      : new Error('Search failed');
  }

  const matchedPages = searchQuickNavigationPages(trimmed);
  const filteredPages = canAccessPage
    ? matchedPages.filter((page) => canAccessPage(page.href))
    : matchedPages;

  return {
    members: membersResult.status === 'fulfilled' ? membersResult.value : [],
    billingRules: allowBillingRules && rulesResult.status === 'fulfilled' ? rulesResult.value : [],
    receipts: canReadReceipts && receiptsResult.status === 'fulfilled' ? receiptsResult.value : [],
    owners: ownersResult.status === 'fulfilled' ? ownersResult.value : [],
    branches: allowBranches && branchesResult.status === 'fulfilled' ? branchesResult.value : [],
    vehicleTypes: allowVehicleTypes && vehicleTypesResult.status === 'fulfilled' ? vehicleTypesResult.value : [],
    pages: filteredPages,
  };
}
