import type { QueryClient } from '@tanstack/react-query';

import { billingRulesApi } from '@/features/billing-rules/api/billingRulesApi';
import type { BillingRuleConfig } from '@/features/billing-rules/model/types';
import type { MemberVehicleDetails } from '@/features/members/api/member-vehicle.api';
import { parseBillResource } from '@/features/receipts/api/bill-resource.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import {
  searchMemberTransactionVehicles,
  type ServerMemberTransactionVehicleMatch,
} from '@/features/reports/api/reports-v1.api';
import { endpoints } from '@/lib/api/endpoints';
import { searchResourceFast } from '@/lib/api/stream-resource';
import { billingRulesKeys, receiptsKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

export type MemberSearchResult = {
  id: string;
  name: string;
  membershipNumber: string;
  vehicleNumber: string;
  status: string;
  registrationDateBs: string;
  registrationFiscalYear: string;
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

export type GlobalSearchResults = {
  members: MemberSearchResult[];
  billingRules: BillingRuleSearchResult[];
  receipts: ReceiptSearchResult[];
};

const MAX_RESULTS_PER_GROUP = 8;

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
  }));
}

export function filterCachedVehiclesForSearch(
  vehicles: readonly MemberVehicleDetails[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): MemberSearchResult[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [];

  const matched: MemberSearchResult[] = [];
  for (const vehicle of vehicles) {
    const haystack = [
      vehicle.vehicleId,
      vehicle.vehicleNumber,
      vehicle.sawariDhaniName,
      vehicle.sanchalakName,
      vehicle.phone,
      vehicle.branch,
      ...(vehicle.previousVehicleNumbers ?? []),
    ]
      .join(' ')
      .toLocaleLowerCase();
    if (!haystack.includes(normalized)) continue;

    matched.push({
      id: vehicle.vehicleId || vehicle.vehicleNumber,
      name: vehicle.sawariDhaniName || vehicle.sanchalakName || vehicle.vehicleNumber || '—',
      membershipNumber: vehicle.vehicleId || vehicle.vehicleNumber,
      vehicleNumber: vehicle.vehicleNumber,
      status: vehicle.isDisplaced ? 'INACTIVE' : 'ACTIVE',
      registrationDateBs: '',
      registrationFiscalYear: vehicle.branch,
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
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized || !config) return [];

  const feeHeadById = new Map(config.feeHeads.map((head) => [head.id, head.name]));
  const matched: BillingRuleSearchResult[] = [];

  for (const rule of config.rules) {
    const feeHeadName = feeHeadById.get(rule.feeHeadId) ?? `Fee Head #${rule.feeHeadId}`;
    const haystack = [
      rule.id,
      feeHeadName,
      rule.fiscalYear,
      rule.scope,
      rule.frequency,
      rule.validity,
      rule.meetingReference ?? '',
    ]
      .join(' ')
      .toLocaleLowerCase();

    if (!haystack.includes(normalized)) continue;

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

export function filterReceiptsForSearch(
  receipts: readonly ReceiptRecord[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): ReceiptSearchResult[] {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return [];

  const matched: ReceiptSearchResult[] = [];
  for (const receipt of receipts) {
    const vehicle = receipt.bill?.content?.vehicle;
    const haystack = [
      receipt.receiptNumber,
      receipt.vehicleNumber,
      receipt.customerName,
      receipt.customerPhone,
      vehicle?.ownerName ?? '',
      vehicle?.operatorName ?? '',
      receipt.fiscalYear,
    ]
      .join(' ')
      .toLocaleLowerCase();

    if (!haystack.includes(normalized)) continue;

    matched.push({
      id: receipt.id,
      receiptNumber: receipt.receiptNumber,
      fiscalYear: receipt.fiscalYear,
      vehicleNumber: receipt.vehicleNumber,
      status: receipt.status,
      totalAmount: receipt.totalAmount,
      memberName: receipt.customerName || vehicle?.ownerName || null,
      membershipNumber: vehicle?.id || receipt.vehicleNumber || null,
      dueDate: receipt.validUntil || null,
      dueDateBs: receipt.validUntil || null,
      dueDateFiscalYear: receipt.fiscalYear,
    });
    if (matched.length >= limit) break;
  }

  return matched;
}

function mapParsedBillRowsToSearchResults(
  rows: readonly unknown[],
  query: string,
  limit = MAX_RESULTS_PER_GROUP,
): ReceiptSearchResult[] {
  const parsed: ReceiptRecord[] = [];
  const seenIds = new Set<string>();
  for (const row of rows) {
    try {
      const receipt = parseBillResource(row);
      if (seenIds.has(receipt.id)) continue;
      seenIds.add(receipt.id);
      parsed.push(receipt);
    } catch {
      // Skip malformed partial rows from search matches.
    }
  }
  const filtered = filterReceiptsForSearch(parsed, query, limit);
  if (filtered.length > 0) return filtered;
  return parsed.slice(0, limit).map((receipt) => ({
    id: receipt.id,
    receiptNumber: receipt.receiptNumber,
    fiscalYear: receipt.fiscalYear,
    vehicleNumber: receipt.vehicleNumber,
    status: receipt.status,
    totalAmount: receipt.totalAmount,
    memberName: receipt.customerName || receipt.bill?.content?.vehicle?.ownerName || null,
    membershipNumber: receipt.bill?.content?.vehicle?.id || receipt.vehicleNumber || null,
    dueDate: receipt.validUntil || null,
    dueDateBs: receipt.validUntil || null,
    dueDateFiscalYear: receipt.fiscalYear,
  }));
}

async function searchBackendReceiptsTargeted(
  query: string,
  signal?: AbortSignal,
): Promise<ReceiptSearchResult[]> {
  const normalized = query.trim();
  if (!normalized) return [];

  const lookups: Promise<unknown[]>[] = [
    searchResourceFast(endpoints.resources.bill, {
      field: 'vehicleNumber',
      value: normalized,
      limit: MAX_RESULTS_PER_GROUP,
      signal,
    }),
  ];
  if (/^\d{1,12}$/u.test(normalized)) {
    lookups.push(
      searchResourceFast(endpoints.resources.bill, {
        field: 'id',
        value: normalized,
        limit: MAX_RESULTS_PER_GROUP,
        signal,
      }),
    );
  }

  const settled = await Promise.allSettled(lookups);
  const combinedRows: unknown[] = [];
  let hasFulfilled = false;
  let firstError: unknown;

  for (const item of settled) {
    if (item.status === 'fulfilled') {
      hasFulfilled = true;
      combinedRows.push(...item.value);
    } else if (firstError === undefined) {
      firstError = item.reason;
    }
  }

  if (!hasFulfilled && firstError !== undefined) {
    throw firstError;
  }

  return mapParsedBillRowsToSearchResults(combinedRows, normalized, MAX_RESULTS_PER_GROUP);
}

export async function executeGlobalSearch(
  query: string,
  {
    queryClient,
    signal,
  }: {
    queryClient: QueryClient;
    signal?: AbortSignal;
  },
): Promise<GlobalSearchResults> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { members: [], billingRules: [], receipts: [] };
  }

  const cachedReceipts = queryClient.getQueryData<ReceiptRecord[]>(receiptsKeys.lists());

  const [membersResult, rulesResult, receiptsResult] = await Promise.allSettled([
    searchMemberTransactionVehicles(trimmed, signal).then((matches) => {
      if (matches.length > 0) {
        return mapMemberVehicleMatchesToSearchResults(matches);
      }
      const cachedVehicles = queryClient.getQueryData<MemberVehicleDetails[]>(vehicleResourceKeys.list());
      return cachedVehicles ? filterCachedVehiclesForSearch(cachedVehicles, trimmed) : [];
    }),
    queryClient
      .ensureQueryData({
        queryKey: billingRulesKeys.config(),
        queryFn: () => billingRulesApi.list(),
        staleTime: 5 * 60 * 1000,
      })
      .then((doc) => filterBillingRulesForSearch(doc.config, trimmed)),
    cachedReceipts
      ? Promise.resolve(filterReceiptsForSearch(cachedReceipts, trimmed))
      : searchBackendReceiptsTargeted(trimmed, signal),
  ]);

  if (
    membersResult.status === 'rejected'
    && rulesResult.status === 'rejected'
    && receiptsResult.status === 'rejected'
  ) {
    throw membersResult.reason instanceof Error
      ? membersResult.reason
      : new Error('Search failed');
  }

  const cachedVehicles = queryClient.getQueryData<MemberVehicleDetails[]>(vehicleResourceKeys.list());
  const members = membersResult.status === 'fulfilled'
    ? membersResult.value
    : cachedVehicles
      ? filterCachedVehiclesForSearch(cachedVehicles, trimmed)
      : [];

  return {
    members,
    billingRules: rulesResult.status === 'fulfilled' ? rulesResult.value : [],
    receipts: receiptsResult.status === 'fulfilled' ? receiptsResult.value : [],
  };
}
