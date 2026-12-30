import { cache } from 'react';
import { cookies } from 'next/headers';
import type { QueryClient } from '@tanstack/react-query';

import { DEFAULT_PAGE_SIZE } from '@/components/data-tables/pagination-constants';
import { parseBranchList } from '@/features/administration/branches/schemas/branch.schema';
import { seedBootstrapCaches } from '@/features/bootstrap/utils/seed-bootstrap-caches';
import { parseUserFromAccessToken } from '@/features/auth/api/auth-client';
import { AUTH_SESSION_COOKIE_NAMES } from '@/features/auth/api/token-storage';
import {
  canonicalizeFiscalYearLabel,
  mapBillingRuleResource,
  type BillingRuleResourceDocument,
} from '@/features/billing-rules/api/billingRuleResource';
import type { BillingRule, BillingRuleConfig, FiscalYear } from '@/features/billing-rules/model/types';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import {
  normalizeBootstrapPayload,
  type BootstrapPayload,
} from '@/features/bootstrap/api/bootstrap.api';
import { normalizeDashboardOverviewPayload } from '@/features/dashboard/api/dashboard-overview.api';
import {
  normalizeMembersCountsPayload,
  normalizeMembersProjectedListPayload,
} from '@/features/members/api/members-projected.api';
import {
  createSuperAdminPermissions,
  isSuperAdminRole,
  normalizePermissionCatalog,
  normalizePermissionsResponse,
  normalizeRolePolicy,
} from '@/features/permissions/utils/normalize-permissions';
import { evaluatePermission } from '@/features/permissions/utils/permission-helpers';
import {
  normalizeBillsListPayload,
  type BillsListQueryParams,
} from '@/features/receipts/api/bills-list.api';
import { resolveLockedReceiptBranchName } from '@/features/receipts/utils/receipt-permissions';
import {
  normalizeMahasangPostBody,
  normalizeServerReportPage,
  type ServerReportFilterOptions,
  type ServerReportQueryParams,
} from '@/features/reports/api/reports-v1.api';
import {
  hasValidIncomeReportDateRange,
  readIncomeReportFilters,
} from '@/features/reports/utils/income-report-filters';
import {
  resolveIncomeReportBranchBehavior,
  resolveReportBranchScope,
} from '@/features/reports/utils/report-branch-scope';
import { selectFiscalYearManagement } from '@/features/settings/api/fiscal-year-management.api';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import {
  resolveDefaultMahasangVehicleTypes,
  selectMahasangReportSettings,
} from '@/features/settings/api/mahasang-report-settings.api';
import { matchesTqmsSanghBranch } from '@/features/settings/api/tqms-sangh-branch-filter.api';
import { parseUserList } from '@/features/administration/users/schemas/user.schema';
import {
  normalizeVehicleCompliancePayload,
  normalizeVehicleOwnersPayload,
  normalizeVehiclesListPayload,
} from '@/features/vehicle/api/vehicles-projected.api';
import type { VehicleBlacklistRecord } from '@/features/vehicle/blacklist';
import { dedupeVehicleBlacklistRecords } from '@/features/vehicle/blacklist/utils/dedupe-vehicle-blacklist';
import type { ArrearsView } from '@/features/vehicle/compliance/utils/arrears-list';
import { parseVehicleCategoryListResponse } from '@/features/vehicle/type/schemas/vehicle-type.schema';
import { endpoints } from '@/lib/api/endpoints';
import { resolveTenantHeaderValue } from '@/lib/api/request-context';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import { memberKeys } from '@/lib/query/member-keys';
import { createQueryClient } from '@/lib/query/query-client';
import {
  administrationKeys,
  billingRulesKeys,
  bootstrapKeys,
  dashboardKeys,
  permissionsKeys,
  receiptsKeys,
  reportsKeys,
  vehicleBlacklistKeys,
  vehicleResourceKeys,
  vehicleTypeKeys,
} from '@/lib/query/query-keys';
import type { User } from '@/types/auth';
import {
  getFiscalYearInputDateRange,
  getNepaliFiscalYear,
  parseFiscalYear,
} from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export type ServerSearchParamsRecord = Record<string, string | string[] | undefined>;

export interface ServerSessionContext {
  token: string;
  user: User;
  sanghBranch: string | null;
  tenantId: string | null;
  branchId: string | null;
  tenantHeader: string | null;
}

export interface ServerFetchOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  timeoutMs?: number;
  session?: ServerSessionContext | null;
}

const DEFAULT_SSR_FETCH_TIMEOUT_MS = 6000;

function isLocalHttpAllowed(url: URL): boolean {
  const isLocalHost = url.hostname === '127.0.0.1' || url.hostname === 'localhost';
  return url.protocol === 'http:' && (
    process.env.NODE_ENV === 'development'
    || process.env.API_PROXY_ALLOW_INTERNAL_HTTP === 'true'
    || isLocalHost
  );
}

export function buildServerBackendUrl(path: string): URL | null {
  const target = process.env.INTERNAL_API_TARGET?.trim() || process.env.API_PROXY_TARGET?.trim();
  if (!target) return null;

  try {
    const url = new URL(target);
    if (url.protocol !== 'https:' && !isLocalHttpAllowed(url)) {
      return null;
    }

    const cleaned = path.replace(/^\/+/u, '');
    const questionIndex = cleaned.indexOf('?');
    const rawPath = questionIndex >= 0 ? cleaned.slice(0, questionIndex) : cleaned;
    const rawSearch = questionIndex >= 0 ? cleaned.slice(questionIndex) : '';
    const segments = rawPath.split('/').filter(Boolean);
    const safePath = segments
      .map((segment) => {
        try {
          return encodeURIComponent(decodeURIComponent(segment));
        } catch {
          return encodeURIComponent(segment);
        }
      })
      .join('/');

    if (segments[0] === 'integrations') {
      url.pathname = `/api/${safePath}`;
    } else {
      url.pathname = `${url.pathname.replace(/\/+$/u, '')}/${safePath}`;
    }
    url.search = rawSearch;
    return url;
  } catch {
    return null;
  }
}

export function getSearchParamString(
  searchParams: ServerSearchParamsRecord | undefined,
  key: string,
): string {
  const raw = searchParams?.[key];
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw) && typeof raw[0] === 'string') return raw[0].trim();
  return '';
}

export function toUrlSearchParams(searchParams?: ServerSearchParamsRecord): URLSearchParams {
  const params = new URLSearchParams();
  if (!searchParams) return params;
  for (const [key, value] of Object.entries(searchParams)) {
    if (typeof value === 'string') {
      params.set(key, value);
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') {
          params.append(key, item);
        }
      }
    }
  }
  return params;
}

export const getServerSessionContext = cache(async (): Promise<ServerSessionContext | null> => {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(AUTH_SESSION_COOKIE_NAMES.accessToken)?.value?.trim() || null;
    if (!token) return null;

    const parsedUser = parseUserFromAccessToken(token);
    if (!parsedUser) return null;

    const cookieSanghBranch = cookieStore.get(AUTH_SESSION_COOKIE_NAMES.sanghBranch)?.value?.trim() || null;
    const cookieTenantId = cookieStore.get(AUTH_SESSION_COOKIE_NAMES.tenantId)?.value?.trim() || null;
    const cookieBranchId = cookieStore.get(AUTH_SESSION_COOKIE_NAMES.branchId)?.value?.trim() || null;

    const sanghBranch = cookieSanghBranch ?? parsedUser.sanghBranch ?? null;
    const tenantId = cookieTenantId ?? parsedUser.tenantId ?? null;
    const branchId = cookieBranchId ?? parsedUser.branchId ?? null;

    const user: User = {
      ...parsedUser,
      ...(sanghBranch && !parsedUser.sanghBranch ? { sanghBranch } : {}),
      ...(tenantId && !parsedUser.tenantId ? { tenantId } : {}),
      ...(branchId && !parsedUser.branchId ? { branchId } : {}),
      ...(sanghBranch && !parsedUser.branchName ? { branchName: sanghBranch } : {}),
    };

    const tenantHeader = resolveTenantHeaderValue({
      sanghBranch,
      tenantId,
    });

    return {
      token,
      user,
      sanghBranch,
      tenantId,
      branchId,
      tenantHeader,
    };
  } catch {
    return null;
  }
});

export async function serverFetchJson<T = unknown>(
  path: string,
  options: ServerFetchOptions = {},
): Promise<T | null> {
  const session = options.session === undefined ? await getServerSessionContext() : options.session;
  if (!session) return null;

  const url = buildServerBackendUrl(path);
  if (!url) return null;

  const headers = new Headers({
    Accept: 'application/json',
    Authorization: `Bearer ${session.token}`,
  });

  if (session.tenantHeader) {
    headers.set('X-Tenant-Id', session.tenantHeader);
  }
  if (session.branchId) {
    headers.set('X-Branch-Id', session.branchId);
  }

  const method = options.method ?? 'GET';
  let body: string | undefined;
  if (method === 'POST' && options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_SSR_FETCH_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url.toString(), {
      method,
      headers,
      body,
      cache: 'no-store',
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const text = await response.text();
    if (!text) return null;

    return JSON.parse(text) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

export const getServerBootstrap = cache(async (): Promise<BootstrapPayload | null> => {
  const session = await getServerSessionContext();
  if (!session) return null;

  const payload = await serverFetchJson<unknown>(endpoints.bootstrap, { session });
  if (!payload) return null;

  const normalized = normalizeBootstrapPayload(payload, session.user);
  if (normalized && !normalized.permissions?.loaded && !isSuperAdminRole(session.user.role)) {
    const permissionsPayload = await serverFetchJson<unknown>(endpoints.permissions.me, { session });
    if (permissionsPayload) {
      const normalizedPermissions = normalizePermissionsResponse(permissionsPayload, session.user);
      if (normalizedPermissions.loaded) {
        return {
          ...normalized,
          permissions: normalizedPermissions,
        };
      }
    }
  }
  return normalized;
});

export function resolveServerFiscalYear(
  bootstrap: BootstrapPayload | null,
  override?: string,
): string {
  const normalizedOverride = override?.trim();
  if (normalizedOverride) return normalizedOverride;
  const fromBootstrap = bootstrap?.fiscalYears?.currentFiscalYear?.trim();
  if (fromBootstrap) return fromBootstrap;
  return getNepaliFiscalYear(new Date());
}

export function createServerQueryClient(
  session?: ServerSessionContext | null,
  bootstrap?: BootstrapPayload | null,
): QueryClient {
  const queryClient = createQueryClient();
  if (session && bootstrap) {
    queryClient.setQueryData(
      bootstrapKeys.session(session.user.id, session.user.tenantId),
      bootstrap,
    );
    seedBootstrapCaches(queryClient, bootstrap, session.user);
  }
  return queryClient;
}

function getEffectiveServerPermissions(
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
) {
  if (isSuperAdminRole(session.user.role)) {
    return createSuperAdminPermissions(session.user);
  }
  return bootstrap?.permissions ?? null;
}

function normalizeServerFilterOptionsPayload(payload: unknown): ServerReportFilterOptions | null {
  const parsed = asRecord(parseJsonIfString(payload));
  if (!parsed) return null;
  const data = asRecord(parseJsonIfString(parsed.data ?? parsed.Data)) ?? parsed;

  const readList = (keys: readonly string[]): string[] => {
    for (const key of keys) {
      const candidate = data[key];
      if (!Array.isArray(candidate)) continue;
      return Array.from(new Set(
        candidate
          .map((entry) => {
            if (typeof entry === 'string') return entry.trim();
            const nested = asRecord(entry);
            const label = nested?.name ?? nested?.label ?? nested?.code ?? nested?.value ?? nested?.id;
            return typeof label === 'string' || typeof label === 'number' ? String(label).trim() : '';
          })
          .filter(Boolean),
      ));
    }
    return [];
  };

  const readOptionList = (keys: readonly string[]): Array<{ value: string; label: string }> => {
    for (const key of keys) {
      const candidate = data[key];
      if (!Array.isArray(candidate)) continue;
      const byValue = new Map<string, { value: string; label: string }>();
      for (const entry of candidate) {
        if (typeof entry === 'string') {
          const trimmed = entry.trim();
          if (trimmed && !byValue.has(trimmed)) {
            byValue.set(trimmed, { value: trimmed, label: trimmed });
          }
          continue;
        }
        const nested = asRecord(entry);
        if (!nested) continue;
        const rawValue = nested.value ?? nested.id ?? nested.code ?? nested.name ?? nested.label ?? nested.title;
        const rawLabel = nested.label ?? nested.name ?? nested.title ?? nested.value ?? nested.code ?? nested.id;
        const value = typeof rawValue === 'string' || typeof rawValue === 'number' ? String(rawValue).trim() : '';
        const label = typeof rawLabel === 'string' || typeof rawLabel === 'number' ? String(rawLabel).trim() : value;
        if (value && !byValue.has(value)) {
          byValue.set(value, { value, label: label || value });
        }
      }
      return Array.from(byValue.values());
    }
    return [];
  };

  return {
    fiscalYears: readList(['fiscalYears', 'fiscal_years']),
    branches: readList(['branches', 'sanghBranches', 'sangh_branches']),
    vehicleTypes: readList(['vehicleTypes', 'vehicle_types', 'vehicleCategories', 'vehicle_categories']),
    paymentMethods: readList(['paymentMethods', 'payment_methods']),
    statuses: readList(['statuses']),
    feeHeads: readList(['feeHeads', 'fee_heads']),
    feeHeadOptions: readOptionList(['feeHeads', 'fee_heads']),
    raw: data,
  };
}

function buildBillingRuleDocumentFromRaw(
  raw: unknown,
  bootstrap: BootstrapPayload | null,
): BillingRuleResourceDocument | null {
  const parsed = parseJsonIfString(raw);
  const root = asRecord(parsed);
  const data = asRecord(parseJsonIfString(root?.data ?? root?.Data));
  const candidateArray = Array.isArray(parsed)
    ? parsed
    : Array.isArray(root?.items)
      ? root.items
      : Array.isArray(root?.Items)
        ? root.Items
        : Array.isArray(data?.items)
          ? data.items
          : Array.isArray(data?.Items)
            ? data.Items
            : unwrapResourceRows(parsed);

  const documents = candidateArray.flatMap((row) => {
    try {
      const doc = mapBillingRuleResource(row);
      return (
        doc.config.feeHeads.length > 0
        || doc.config.fiscalYears.length > 0
        || doc.config.rules.length > 0
      )
        ? [doc]
        : [];
    } catch {
      return [];
    }
  });

  const feeHeadsMap = new Map<string, BillingRuleConfig['feeHeads'][number]>();
  const fiscalYearsMap = new Map<string, FiscalYear>();
  const rulesMap = new Map<string, BillingRule>();

  for (const { config } of documents) {
    if (config.rules.length === 0 && config.feeHeads.length === 0) {
      for (const fy of config.fiscalYears) fiscalYearsMap.set(fy.id, fy);
    }
  }
  for (const { config } of documents) {
    if (config.rules.length === 0) {
      for (const fh of config.feeHeads) feeHeadsMap.set(fh.id, fh);
    }
  }
  for (const { config } of documents) {
    for (const fh of config.feeHeads) {
      if (!feeHeadsMap.has(fh.id)) feeHeadsMap.set(fh.id, fh);
    }
    for (const fy of config.fiscalYears) {
      if (!fiscalYearsMap.has(fy.id)) fiscalYearsMap.set(fy.id, fy);
    }
    for (const rule of config.rules) rulesMap.set(rule.id, rule);
  }

  const groupedSettings = buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved);
  const managedYears = groupedSettings ? selectFiscalYearManagement(groupedSettings).fiscalYears : [];
  const mergedFiscalYears = new Map<string, FiscalYear>(
    managedYears.map((year) => [year.id, year]),
  );

  const feeHeads = sortFeeHeadsByDisplayOrder(Array.from(feeHeadsMap.values())).map((fh) => (
    fh.fiscalYear
      ? { ...fh, fiscalYear: canonicalizeFiscalYearLabel(fh.fiscalYear) ?? fh.fiscalYear }
      : fh
  ));
  const rules = Array.from(rulesMap.values()).map((rule) => ({
    ...rule,
    fiscalYear: canonicalizeFiscalYearLabel(rule.fiscalYear) ?? rule.fiscalYear,
  }));

  const referencedFiscalYears = new Set<string>([
    ...rules.map((rule) => rule.fiscalYear),
    ...feeHeads.flatMap((fh) => (fh.fiscalYear ? [fh.fiscalYear] : [])),
  ]);
  for (const fyId of referencedFiscalYears) {
    if (mergedFiscalYears.has(fyId)) continue;
    const label = canonicalizeFiscalYearLabel(fyId);
    if (label) {
      const range = getFiscalYearInputDateRange(label);
      mergedFiscalYears.set(label, {
        id: label,
        code: label,
        name: label,
        startDate: range?.from ?? '',
        endDate: range?.to ?? '',
        status: 'INACTIVE',
        isDefault: false,
      });
      continue;
    }
    const existing = fiscalYearsMap.get(fyId);
    mergedFiscalYears.set(fyId, {
      id: fyId,
      ...(existing?.code ? { code: existing.code } : {}),
      name: existing?.name || fyId,
      startDate: existing?.startDate ?? '',
      endDate: existing?.endDate ?? '',
      status: 'INACTIVE',
      isDefault: false,
    });
  }

  const fiscalYears = Array.from(mergedFiscalYears.values()).sort((left, right) => {
    const leftYear = parseFiscalYear(left.code ?? left.name);
    const rightYear = parseFiscalYear(right.code ?? right.name);
    if (leftYear !== null && rightYear !== null && leftYear !== rightYear) {
      return rightYear - leftYear;
    }
    return right.startDate.localeCompare(left.startDate);
  });

  return {
    resourceId: null,
    config: {
      version: 1,
      feeHeads,
      fiscalYears,
      rules,
    },
  };
}

function mapServerBlacklistRow(value: unknown): VehicleBlacklistRecord | null {
  const row = asRecord(value);
  if (!row) return null;
  const metadata = asRecord(row.metadata);
  const readText = (record: JsonRecord, keys: readonly string[]): string => {
    for (const key of keys) {
      const candidate = record[key];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
      if (typeof candidate === 'number' && Number.isFinite(candidate)) return String(candidate);
    }
    return '';
  };
  const asText = (candidate: unknown): string => (
    typeof candidate === 'string' || typeof candidate === 'number' ? String(candidate).trim() : ''
  );

  const vehicleId = readText(row, ['vehicleId', 'vehicle_id']);
  const vehicleNumber = readText(row, ['vehicleNumber', 'vehicle_number']);
  if (!vehicleId && !vehicleNumber) return null;

  const id = readText(row, ['vehicleResourceId', 'vehicle_resource_id', 'cacheId', 'cache_id', 'id']) || vehicleId;
  const memberNumber = readText(row, ['memberNumber', 'member_number']);
  const billNumber = readText(row, ['billNumber', 'bill_number']);
  const statusText = asText(row.status).toUpperCase();
  const isBlacklisted = (
    row.isBlacklisted === true
    || row.is_blacklisted === true
    || statusText === 'BLACKLISTED'
    || metadata?.isBlacklisted === true
  );
  const rawTags = row.currentTags ?? row.current_tags ?? row.tags ?? metadata?.tags;
  const tags = Array.isArray(rawTags)
    ? [...new Set(rawTags.map((tag) => (typeof tag === 'string' ? tag.trim() : '')).filter(Boolean))]
    : [];

  return {
    id,
    memberNumber,
    billNumber,
    vehicleId: vehicleId || id,
    vehicleNumber,
    vehicleType: readText(row, ['vehicleType', 'vehicle_type', 'tqmsVehicleType', 'tqms_vehicle_type']),
    ownerName: readText(row, ['ownerName', 'sawariDhaniName', 'owner_name', 'sanchalakName', 'operatorName']),
    phone: asText(row.phone),
    branch: readText(row, ['branchName', 'branch', 'sanghBranch', 'sangh_branch']),
    performedBy: asText(row.performedBy ?? row.performed_by ?? metadata?.performedBy) || null,
    isBlacklisted,
    blacklistedReason: asText(row.blacklistedReason ?? row.blacklisted_reason ?? metadata?.blacklistedReason) || null,
    blacklistedAt: asText(row.blacklistedAt ?? row.blacklisted_at ?? metadata?.blacklistedAt) || null,
    blacklistRemovalReason: asText(
      row.blacklistRemovalReason ?? row.blacklist_removal_reason ?? metadata?.blacklistRemovalReason,
    ) || null,
    blacklistSource: memberNumber ? 'billing-member' : 'tqms',
    tags,
  };
}

export async function prefetchServerDashboardOverview(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const defaultFiscalYear = resolveServerFiscalYear(bootstrap);
  const requestedFiscalYear = getSearchParamString(searchParams, 'fiscalYear');
  const targets = Array.from(new Set([defaultFiscalYear, ...(requestedFiscalYear ? [requestedFiscalYear] : [])]));

  await Promise.all(
    targets.map(async (fiscalYear) => {
      const payload = await serverFetchJson<unknown>(
        endpoints.dashboard.overview({ fiscalYear }),
        { session },
      );
      const normalized = payload ? normalizeDashboardOverviewPayload(payload, fiscalYear) : null;
      if (normalized) {
        queryClient.setQueryData(dashboardKeys.overview(fiscalYear, undefined, false), normalized);
      }
    }),
  );
}

export async function prefetchServerReceipts(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  if (permissions && !evaluatePermission(permissions, { resource: 'BillResource', action: 'READ' })) {
    return;
  }

  const rawBootstrapBranchId = bootstrap?.user?.branchId;
  const fallbackAssignedBranchId = (
    permissions?.assignedBranchId
    ?? session.user.branchId
    ?? (typeof rawBootstrapBranchId === 'string' || typeof rawBootstrapBranchId === 'number'
      ? String(rawBootstrapBranchId)
      : undefined)
  );
  const lockedBranchName = permissions
    ? resolveLockedReceiptBranchName(permissions, bootstrap?.branches ?? [], fallbackAssignedBranchId)
    : undefined;

  const defaultFiscalYear = resolveServerFiscalYear(bootstrap);
  const defaultParams: BillsListQueryParams = {
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    ...(defaultFiscalYear !== 'all' ? { fiscalYear: defaultFiscalYear } : {}),
    ...(lockedBranchName ? { branch: lockedBranchName } : {}),
  };

  const paramSets: BillsListQueryParams[] = [defaultParams];

  const rawPage = Number.parseInt(getSearchParamString(searchParams, 'page'), 10);
  const rawPageSize = Number.parseInt(getSearchParamString(searchParams, 'pageSize'), 10);
  const urlFiscalYear = getSearchParamString(searchParams, 'fiscalYear');
  const urlSearch = getSearchParamString(searchParams, 'search');
  const urlSortBy = getSearchParamString(searchParams, 'sortBy');
  const urlSortDir = getSearchParamString(searchParams, 'sortDir');
  const resolvedPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const resolvedPageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? rawPageSize : DEFAULT_PAGE_SIZE;
  const resolvedFiscalYear = urlFiscalYear || defaultFiscalYear;
  const hasUrlOverrides = (
    resolvedPage !== 1
    || resolvedPageSize !== DEFAULT_PAGE_SIZE
    || (Boolean(urlFiscalYear) && urlFiscalYear !== defaultFiscalYear)
    || Boolean(urlSearch)
    || Boolean(urlSortBy && (urlSortDir === 'asc' || urlSortDir === 'desc'))
  );

  if (hasUrlOverrides) {
    const filteredParams: BillsListQueryParams = {
      page: resolvedPage,
      pageSize: resolvedPageSize,
      ...(resolvedFiscalYear !== 'all' ? { fiscalYear: resolvedFiscalYear } : {}),
      ...(urlSearch ? { search: urlSearch } : {}),
      ...(lockedBranchName ? { branch: lockedBranchName } : {}),
      ...(urlSortBy && (urlSortDir === 'asc' || urlSortDir === 'desc')
        ? { sortBy: urlSortBy, sortDir: urlSortDir }
        : {}),
      includeFilterOptions: false,
    };
    paramSets.push(filteredParams);
  }

  await Promise.all(
    paramSets.map(async (params) => {
      const payload = await serverFetchJson<unknown>(endpoints.bills.list(params), { session });
      const normalized = payload ? normalizeBillsListPayload(payload, params) : null;
      if (normalized) {
        queryClient.setQueryData(receiptsKeys.projectedList(params), normalized);
      }
    }),
  );
}

export async function prefetchServerMembers(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const defaultFiscalYear = resolveServerFiscalYear(bootstrap);
  const urlFiscalYear = getSearchParamString(searchParams, 'fiscalYear');
  const fiscalYear = urlFiscalYear || defaultFiscalYear;

  const defaultListParams = {
    tab: 'all' as const,
    fiscalYear: defaultFiscalYear,
    search: undefined,
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  };

  const tasks: Promise<void>[] = [
    serverFetchJson<unknown>(endpoints.members.counts({ fiscalYear: defaultFiscalYear }), { session })
      .then((payload) => {
        const normalized = payload ? normalizeMembersCountsPayload(payload) : null;
        if (normalized) {
          queryClient.setQueryData(memberKeys.counts(defaultFiscalYear), normalized);
        }
      }),
    serverFetchJson<unknown>(endpoints.members.list(defaultListParams), { session })
      .then((payload) => {
        const normalized = payload ? normalizeMembersProjectedListPayload(payload, defaultListParams) : null;
        if (normalized) {
          queryClient.setQueryData(memberKeys.projectedList(defaultListParams), normalized);
        }
      }),
  ];

  const validTabs = new Set(['all', 'active', 'new', 'inactive', 'displaced', 'blacklisted']);
  const rawTab = getSearchParamString(searchParams, 'tab');
  const resolvedTab = (validTabs.has(rawTab) ? rawTab : 'all') as
    'all' | 'active' | 'new' | 'inactive' | 'displaced' | 'blacklisted';
  const rawPage = Number.parseInt(getSearchParamString(searchParams, 'page'), 10);
  const rawPageSize = Number.parseInt(getSearchParamString(searchParams, 'pageSize'), 10);
  const urlSearch = getSearchParamString(searchParams, 'search');
  const resolvedPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const resolvedPageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? rawPageSize : DEFAULT_PAGE_SIZE;

  if (
    resolvedTab !== 'all'
    || fiscalYear !== defaultFiscalYear
    || Boolean(urlSearch)
    || resolvedPage !== 1
    || resolvedPageSize !== DEFAULT_PAGE_SIZE
  ) {
    const urlListParams = {
      tab: resolvedTab,
      fiscalYear,
      search: urlSearch || undefined,
      page: resolvedPage,
      pageSize: resolvedPageSize,
    };
    tasks.push(
      serverFetchJson<unknown>(endpoints.members.list(urlListParams), { session })
        .then((payload) => {
          const normalized = payload ? normalizeMembersProjectedListPayload(payload, urlListParams) : null;
          if (normalized) {
            queryClient.setQueryData(memberKeys.projectedList(urlListParams), normalized);
          }
        }),
    );
    if (fiscalYear !== defaultFiscalYear) {
      tasks.push(
        serverFetchJson<unknown>(endpoints.members.counts({ fiscalYear }), { session })
          .then((payload) => {
            const normalized = payload ? normalizeMembersCountsPayload(payload) : null;
            if (normalized) {
              queryClient.setQueryData(memberKeys.counts(fiscalYear), normalized);
            }
          }),
      );
    }
  }

  await Promise.all(tasks);
}

export async function prefetchServerVehicleCompliance(
  queryClient: QueryClient,
  session: ServerSessionContext,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const defaultParams = {
    view: 'membership' as ArrearsView,
    branch: undefined,
    complianceStatus: undefined,
    overdueAge: undefined,
    phoneFilter: undefined,
    vehicleType: undefined,
    dateFrom: undefined,
    dateTo: undefined,
    search: undefined,
    sortBy: 'vehicleNumber',
    sortOrder: 'asc',
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
  };

  const validProjectedViews = new Set<ArrearsView>([
    'membership',
    'neverBilled',
    'insurance',
    'bluebook',
    'checkPass',
    'routePermit',
  ]);
  const rawView = getSearchParamString(searchParams, 'view') as ArrearsView;
  const rawPage = Number.parseInt(getSearchParamString(searchParams, 'page'), 10);
  const rawPageSize = Number.parseInt(getSearchParamString(searchParams, 'pageSize'), 10);
  const resolvedView: ArrearsView = validProjectedViews.has(rawView) ? rawView : 'membership';
  const resolvedPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const resolvedPageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? rawPageSize : DEFAULT_PAGE_SIZE;

  const paramSets = [defaultParams];
  if (resolvedView !== 'membership' || resolvedPage !== 1 || resolvedPageSize !== DEFAULT_PAGE_SIZE) {
    paramSets.push({
      ...defaultParams,
      view: resolvedView,
      page: resolvedPage,
      pageSize: resolvedPageSize,
    });
  }

  await Promise.all(
    paramSets.map(async (params) => {
      const payload = await serverFetchJson<unknown>(endpoints.vehicles.complianceArrears(params), { session });
      const normalized = payload ? normalizeVehicleCompliancePayload(payload, params) : null;
      if (normalized) {
        queryClient.setQueryData(vehicleResourceKeys.complianceArrears(params), normalized);
      }
    }),
  );
}

export async function prefetchServerVehicleBlacklist(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
): Promise<void> {
  const fiscalYear = resolveServerFiscalYear(bootstrap);
  const sanghBranch = session.sanghBranch?.trim() ?? '';
  const payload = await serverFetchJson<unknown>(
    endpoints.members.list({
      tab: 'all_blacklisted',
      fiscalYear,
      page: 1,
      pageSize: 50,
    }),
    { session },
  );
  if (!payload) return;

  const root = asRecord(payload);
  const data = asRecord(root?.data ?? root?.Data) ?? root;
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(data?.rows)
      ? data.rows
      : Array.isArray(data?.items)
        ? data.items
        : Array.isArray(root?.rows)
          ? root.rows
          : Array.isArray(root?.items)
            ? root.items
            : [];

  const totalRaw = Number(data?.total ?? root?.total);
  // Only hydrate full blacklist array when page 1 covers the complete result set.
  if (Number.isFinite(totalRaw) && totalRaw > rows.length) {
    return;
  }

  const mapped = rows
    .map(mapServerBlacklistRow)
    .filter((entry): entry is VehicleBlacklistRecord => entry !== null && entry.isBlacklisted)
    .filter((entry) => !entry.branch || matchesTqmsSanghBranch(entry.branch, sanghBranch));

  const deduped = dedupeVehicleBlacklistRecords(mapped)
    .sort((left, right) => (right.blacklistedAt ?? '').localeCompare(left.blacklistedAt ?? ''));

  queryClient.setQueryData(vehicleBlacklistKeys.list(sanghBranch, fiscalYear), deduped);
}

export async function prefetchServerVehicleTypes(
  queryClient: QueryClient,
  session: ServerSessionContext,
): Promise<void> {
  const payload = await serverFetchJson<unknown>(endpoints.resources.vehicleCategory.list(), { session });
  if (!payload) return;
  try {
    const records = parseVehicleCategoryListResponse(payload);
    queryClient.setQueryData(vehicleTypeKeys.lists(), records);
  } catch {
    // Fallback to client query on unexpected payload shape.
  }
}

export async function prefetchServerBillingNew(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
): Promise<void> {
  const fiscalYear = resolveServerFiscalYear(bootstrap);
  await Promise.all([
    serverFetchJson<unknown>(endpoints.billingRules.active({ fiscalYear }), { session })
      .then((payload) => {
        if (!payload) return;
        const document = buildBillingRuleDocumentFromRaw(payload, bootstrap);
        if (document) {
          queryClient.setQueryData(billingRulesKeys.active(fiscalYear), document);
        }
      }),
    prefetchServerVehicleTypes(queryClient, session),
  ]);
}

export async function prefetchServerBillingRules(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
): Promise<void> {
  await Promise.all([
    serverFetchJson<unknown>(endpoints.resources.billingRule.list(), { session })
      .then((payload) => {
        if (!payload) return;
        const document = buildBillingRuleDocumentFromRaw(payload, bootstrap);
        if (document) {
          queryClient.setQueryData(billingRulesKeys.config(), document);
        }
      }),
    prefetchServerVehicleTypes(queryClient, session),
  ]);
}

async function prefetchReportFilterOptions(
  queryClient: QueryClient,
  session: ServerSessionContext,
  reportType?: string,
  fiscalYear?: string,
): Promise<void> {
  const normalizedReportType = reportType?.trim() || undefined;
  const normalizedFiscalYear = fiscalYear?.trim() || undefined;
  const query = new URLSearchParams();
  if (normalizedReportType) query.set('reportType', normalizedReportType);
  if (normalizedFiscalYear) query.set('fiscalYear', normalizedFiscalYear);
  const qs = query.toString();
  const path = qs
    ? `${endpoints.reports.filterOptions}?${qs}`
    : endpoints.reports.filterOptions;
  const payload = await serverFetchJson<unknown>(path, { session });
  const normalized = payload ? normalizeServerFilterOptionsPayload(payload) : null;
  if (normalized) {
    queryClient.setQueryData(reportsKeys.filterOptions(normalizedReportType, normalizedFiscalYear), normalized);
  }
}

export async function prefetchServerIncomeReport(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const filters = readIncomeReportFilters(toUrlSearchParams(searchParams));
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  const branchScope = resolveReportBranchScope({
    user: session.user,
    permissions,
    branches: bootstrap?.branches ?? [],
    isReady: Boolean(permissions),
  });

  const tasks: Promise<void>[] = [prefetchReportFilterOptions(queryClient, session)];

  if (hasValidIncomeReportDateRange(filters) && branchScope.status === 'ready') {
    const branchBehavior = resolveIncomeReportBranchBehavior({
      branchScope,
      canShowCrossBranchFilter: !branchScope.isAssignedBranchUser,
      selectedBranchFilter: filters.branch,
    });
    const params: ServerReportQueryParams = {
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
      branch: branchBehavior.apiBranch,
      billType: filters.billType !== 'all' ? filters.billType : undefined,
      feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      dateBasis: filters.dateBasis,
      search: undefined,
    };

    tasks.push(
      serverFetchJson<unknown>(endpoints.reports.income(params), { session })
        .then((payload) => {
          if (!payload) return;
          queryClient.setQueryData(
            reportsKeys.income(params),
            normalizeServerReportPage(payload, params),
          );
        }),
    );
  }

  await Promise.all(tasks);
}

export async function prefetchServerFeeHeadReport(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const filters = readIncomeReportFilters(toUrlSearchParams(searchParams));
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  const branchScope = resolveReportBranchScope({
    user: session.user,
    permissions,
    branches: bootstrap?.branches ?? [],
    isReady: Boolean(permissions),
  });

  if (!hasValidIncomeReportDateRange(filters) || branchScope.status !== 'ready') return;

  const params: ServerReportQueryParams = {
    page: 1,
    pageSize: 500,
    fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
    branch: branchScope.isAssignedBranchUser
      ? (branchScope.branchName || branchScope.branchId || undefined)
      : undefined,
    billType: filters.billType !== 'all' ? filters.billType : undefined,
    dateFrom: filters.dateFrom || undefined,
    dateTo: filters.dateTo || undefined,
    dateBasis: filters.dateBasis,
  };

  const payload = await serverFetchJson<unknown>(endpoints.reports.feeHeadWise(params), { session });
  if (!payload) return;
  const page = normalizeServerReportPage(payload, params);
  if (page.rows.length >= page.total) {
    queryClient.setQueryData(reportsKeys.feeHeadWise(params), page);
  }
}

export async function prefetchServerVehicleCategoryReport(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const filters = readIncomeReportFilters(toUrlSearchParams(searchParams));
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  const branchScope = resolveReportBranchScope({
    user: session.user,
    permissions,
    branches: bootstrap?.branches ?? [],
    isReady: Boolean(permissions),
  });

  const tasks: Promise<void>[] = [
    prefetchReportFilterOptions(queryClient, session),
  ];

  if (hasValidIncomeReportDateRange(filters) && branchScope.status === 'ready') {
    const params: ServerReportQueryParams = {
      page: 1,
      pageSize: 500,
      fiscalYear: filters.fiscalYear !== 'all' ? filters.fiscalYear : undefined,
      branch: branchScope.isAssignedBranchUser
        ? (branchScope.branchName || branchScope.branchId || undefined)
        : undefined,
      feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
    };

    tasks.push(
      serverFetchJson<unknown>(endpoints.reports.vehicleCategory(params), { session })
        .then((payload) => {
          if (!payload) return;
          const page = normalizeServerReportPage(payload, params);
          if (page.rows.length >= page.total) {
            queryClient.setQueryData(reportsKeys.vehicleCategory(params), page);
          }
        }),
    );
  }

  await Promise.all(tasks);
}

export async function prefetchServerMahasangReport(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const filters = readIncomeReportFilters(toUrlSearchParams(searchParams));
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  const branchScope = resolveReportBranchScope({
    user: session.user,
    permissions,
    branches: bootstrap?.branches ?? [],
    isReady: Boolean(permissions),
  });

  const groupedSettings = buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved);
  const mahasangSettings = groupedSettings ? selectMahasangReportSettings(groupedSettings).settings : undefined;
  const defaultVehicleTypes = resolveDefaultMahasangVehicleTypes(mahasangSettings);

  const tasks: Promise<void>[] = [
    prefetchReportFilterOptions(queryClient, session, 'mahasang', filters.fiscalYear),
  ];

  if (hasValidIncomeReportDateRange(filters) && branchScope.status === 'ready') {
    const params: ServerReportQueryParams = {
      page: 1,
      pageSize: 200,
      fiscalYear: filters.fiscalYear || 'all',
      branch: branchScope.isAssignedBranchUser
        ? branchScope.branchId
        : filters.branch !== 'all' ? filters.branch : undefined,
      billType: filters.billType !== 'all' ? filters.billType : undefined,
      feeHead: filters.feeHead !== 'all' ? filters.feeHead : undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      dateBasis: filters.dateBasis,
      vehicleTypes: defaultVehicleTypes,
    };

    tasks.push(
      serverFetchJson<unknown>(endpoints.reports.mahasang(), {
        method: 'POST',
        body: normalizeMahasangPostBody(params),
        session,
      }).then((payload) => {
        if (!payload) return;
        const page = normalizeServerReportPage(payload, params);
        if (page.rows.length >= page.total) {
          queryClient.setQueryData(reportsKeys.mahasang(params), page);
        }
      }),
    );
  }

  await Promise.all(tasks);
}

export async function prefetchServerTqmsMemberRegistry(
  queryClient: QueryClient,
  session: ServerSessionContext,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const defaultParams = {
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    status: 'ACTIVE',
    search: undefined as string | undefined,
  };
  const rawPage = Number.parseInt(getSearchParamString(searchParams, 'page'), 10);
  const rawPageSize = Number.parseInt(getSearchParamString(searchParams, 'pageSize'), 10);
  const urlSearch = getSearchParamString(searchParams, 'search');
  const resolvedPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const resolvedPageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? rawPageSize : DEFAULT_PAGE_SIZE;

  const paramSets = [defaultParams];
  if (resolvedPage !== 1 || resolvedPageSize !== DEFAULT_PAGE_SIZE || Boolean(urlSearch)) {
    paramSets.push({
      page: resolvedPage,
      pageSize: resolvedPageSize,
      status: 'ACTIVE',
      search: urlSearch || undefined,
    });
  }

  await Promise.all(
    paramSets.map(async (params) => {
      const payload = await serverFetchJson<unknown>(
        endpoints.vehicles.list({ fields: 'compact', ...params }),
        { session },
      );
      const normalized = payload ? normalizeVehiclesListPayload(payload, params) : null;
      if (normalized) {
        queryClient.setQueryData(vehicleResourceKeys.projectedList(params), normalized);
      }
    }),
  );
}

export async function prefetchServerTqmsOwnerDirectory(
  queryClient: QueryClient,
  session: ServerSessionContext,
  searchParams?: ServerSearchParamsRecord,
): Promise<void> {
  const defaultParams = {
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    search: undefined as string | undefined,
  };
  const rawPage = Number.parseInt(getSearchParamString(searchParams, 'page'), 10);
  const rawPageSize = Number.parseInt(getSearchParamString(searchParams, 'pageSize'), 10);
  const urlSearch = getSearchParamString(searchParams, 'search');
  const resolvedPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const resolvedPageSize = Number.isFinite(rawPageSize) && rawPageSize >= 1 ? rawPageSize : DEFAULT_PAGE_SIZE;

  const paramSets = [defaultParams];
  if (resolvedPage !== 1 || resolvedPageSize !== DEFAULT_PAGE_SIZE || Boolean(urlSearch)) {
    paramSets.push({
      page: resolvedPage,
      pageSize: resolvedPageSize,
      search: urlSearch || undefined,
    });
  }

  await Promise.all(
    paramSets.map(async (params) => {
      const payload = await serverFetchJson<unknown>(endpoints.vehicles.owners(params), { session });
      const normalized = payload ? normalizeVehicleOwnersPayload(payload, params) : null;
      if (normalized) {
        queryClient.setQueryData(vehicleResourceKeys.owners(params), normalized);
      }
    }),
  );
}

export async function prefetchServerUsers(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
): Promise<void> {
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  const canReadUsers = !permissions || evaluatePermission(permissions, { resource: 'UserResource', action: 'READ' });
  const tenantId = session.tenantId ?? session.user.tenantId;

  const tasks: Promise<void>[] = [];
  if (canReadUsers) {
    tasks.push(
      serverFetchJson<unknown>(endpoints.resources.user.list(), { session })
        .then((payload) => {
          if (!payload) return;
          try {
            queryClient.setQueryData(administrationKeys.users(), parseUserList(payload));
          } catch {
            // Fall back to client query if payload shape differs.
          }
        }),
    );
  }

  tasks.push(
    serverFetchJson<unknown>(endpoints.permissions.catalog, { session })
      .then((payload) => {
        if (!payload) return;
        queryClient.setQueryData(permissionsKeys.catalog(), normalizePermissionCatalog(payload));
      }),
    serverFetchJson<unknown>(endpoints.permissions.list(tenantId ?? undefined), { session })
      .then((payload) => {
        if (!payload) return;
        const parsed = parseJsonIfString(payload);
        const record = asRecord(parsed);
        let rows: unknown[] = [];
        if (record) {
          const nested = record.policies ?? record.permissions;
          if (Array.isArray(nested)) {
            rows = nested;
          } else {
            const dataRec = asRecord(record.data);
            const deepNested = dataRec?.policies ?? dataRec?.permissions;
            rows = Array.isArray(deepNested) ? deepNested : unwrapResourceRows(parsed);
          }
        } else {
          rows = unwrapResourceRows(parsed);
        }
        const policies = rows
          .map(normalizeRolePolicy)
          .filter((policy): policy is NonNullable<ReturnType<typeof normalizeRolePolicy>> => policy !== null);
        queryClient.setQueryData(permissionsKeys.policies(tenantId ?? undefined), policies);
      }),
  );

  // Intentionally do NOT prefetch auditKeys.loginLogs here (search/AuditTrailResource/action/LOGIN/200 hangs >12s).
  await Promise.all(tasks);
}

export async function prefetchServerBranches(
  queryClient: QueryClient,
  session: ServerSessionContext,
  bootstrap: BootstrapPayload | null,
): Promise<void> {
  const permissions = getEffectiveServerPermissions(session, bootstrap);
  const canReadBranches = !permissions || evaluatePermission(permissions, { resource: 'BranchResource', action: 'READ' });
  if (!canReadBranches) return;

  const payload = await serverFetchJson<unknown>(endpoints.resources.branch.list(), { session });
  if (!payload) return;

  try {
    queryClient.setQueryData(administrationKeys.branchesAll(), parseBranchList(payload));
  } catch {
    // Fall back to client query if payload shape differs.
  }
}
