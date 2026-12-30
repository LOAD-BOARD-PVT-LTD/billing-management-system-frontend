import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import {
  normalizeUserLoginLogEntry,
  type UserLoginLogEntry,
} from './user-login-logs.api';
import { parseUser } from '../schemas/user.schema';
import type { UserRecord } from '../types/user.types';

const DEFAULT_PAGE_SIZE = 200;
const MAX_USERS_LIST_PAGES = 10;

export interface UsersListV1Params {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  role?: string;
  branch?: string;
  signal?: AbortSignal;
}

export interface UsersListV1PageResult {
  items: UserRecord[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readPositiveInt(record: JsonRecord | null, keys: readonly string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return Math.trunc(value);
    }
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.trunc(parsed);
      }
    }
  }
  return null;
}

function toTimestampMs(value: string | null | undefined): number {
  if (!value) return -1;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : -1;
}

function normalizeProjectedLoginHistory(
  rawHistory: unknown,
  userContext: {
    id: string;
    name: string;
    email: string;
    role: string;
    branchName: string | null;
    sanghBranch: string;
    tenantId: string;
  },
): UserLoginLogEntry[] | undefined {
  if (!Array.isArray(rawHistory)) return undefined;

  const deduped = new Map<string, UserLoginLogEntry>();
  rawHistory.forEach((rawItem, index) => {
    const entryObj = asRecord(parseJsonIfString(rawItem));
    if (!entryObj) return;

    const actionValue = readString(entryObj, ['action', 'event', 'event_type', 'eventType', 'operation']) || 'LOGIN';
    const enrichedInput: JsonRecord = {
      ...entryObj,
      action: actionValue,
      id: entryObj.id ?? entryObj.auditId ?? entryObj.audit_id ?? `${userContext.id}-login-${index + 1}`,
      actorId: entryObj.actorId ?? entryObj.actor_id ?? entryObj.userId ?? entryObj.user_id ?? userContext.id,
      actorName: entryObj.actorName ?? entryObj.actor_name ?? entryObj.userName ?? entryObj.user_name ?? (userContext.name || userContext.email),
      actorEmail: entryObj.actorEmail ?? entryObj.actor_email ?? entryObj.userEmail ?? entryObj.user_email ?? userContext.email,
      actorRole: entryObj.actorRole ?? entryObj.actor_role ?? entryObj.role ?? userContext.role,
      resourceId: entryObj.resourceId ?? entryObj.resource_id ?? userContext.id,
      sanghBranch: entryObj.sanghBranch ?? entryObj.sangh_branch ?? userContext.sanghBranch,
      tenantId: entryObj.tenantId ?? entryObj.tenant_id ?? userContext.tenantId,
      branchName: entryObj.branchName ?? entryObj.branch_name ?? userContext.branchName ?? userContext.sanghBranch,
      timestamp: (
        entryObj.timestamp
        ?? entryObj.createdAt
        ?? entryObj.created_at
        ?? entryObj.occurredAt
        ?? entryObj.occurred_at
        ?? entryObj.loginAt
        ?? entryObj.login_at
        ?? entryObj.performedAt
        ?? entryObj.performed_at
      ),
    };

    const normalized = normalizeUserLoginLogEntry(enrichedInput, index);
    if (!normalized) return;
    const key = normalized.auditId || normalized.id;
    if (!deduped.has(key)) {
      deduped.set(key, normalized);
    }
  });

  return Array.from(deduped.values()).sort(
    (left, right) => toTimestampMs(right.timestamp) - toTimestampMs(left.timestamp),
  );
}

export function normalizeUserListV1Item(input: unknown): UserRecord | null {
  const rawRecord = asRecord(parseJsonIfString(input));
  if (!rawRecord) return null;

  let baseUser: UserRecord | null = null;
  const inner = asRecord(parseJsonIfString(rawRecord.inner_content ?? rawRecord.innerContent));
  if (rawRecord.resource_name === 'UserResource' && inner) {
    try {
      baseUser = parseUser(rawRecord);
    } catch {
      baseUser = null;
    }
  }

  const source = inner ?? rawRecord;
  const id = baseUser?.id || readString(rawRecord, ['id', 'userId', 'user_id']) || readString(source, ['id', 'userId', 'user_id']);
  const email = baseUser?.email || readString(source, ['email', 'userEmail', 'user_email']);
  if (!id || !email) return null;

  const name = baseUser?.name || readString(source, ['name', 'fullName', 'full_name', 'username']);
  const phone = baseUser?.phone ?? (readString(source, ['phone', 'mobile', 'phoneNumber', 'phone_number']) || null);
  const role = baseUser?.role || readString(source, ['role'], 'User');
  const status = baseUser?.status ?? (readString(source, ['status']) || null);
  const branchIdRaw = baseUser?.branchId ?? (readString(source, ['branchId', 'branch_id']) || null);
  const branchObj = asRecord(parseJsonIfString(source.branch));
  const branchName = (
    readString(source, ['branchName', 'branch_name'])
    || readString(rawRecord, ['branchName', 'branch_name'])
    || readString(branchObj, ['name', 'branchName'])
    || null
  );
  const sanghBranch = (
    readString(rawRecord, ['sanghBranch', 'sangh_branch'])
    || readString(source, ['sanghBranch', 'sangh_branch'])
  );
  const tenantId = (
    readString(rawRecord, ['tenantId', 'tenant_id', 'organizationId', 'organization_id'])
    || readString(source, ['tenantId', 'tenant_id', 'organizationId', 'organization_id'])
  );

  const rawLoginHistory = rawRecord.loginHistory ?? rawRecord.login_history ?? source.loginHistory ?? source.login_history;
  const loginHistory = normalizeProjectedLoginHistory(rawLoginHistory, {
    id,
    name,
    email,
    role,
    branchName,
    sanghBranch,
    tenantId,
  });

  const explicitLastLogin = (
    baseUser?.lastLoginAt
    || readString(rawRecord, ['lastLogin', 'lastLoginAt', 'last_login', 'last_login_at', 'lastLoggedInAt'])
    || readString(source, ['lastLogin', 'lastLoginAt', 'last_login', 'last_login_at', 'lastLoggedInAt'])
    || null
  );
  const historyFallbackLogin = loginHistory
    ? (
        loginHistory.find((entry) => entry.outcome === 'SUCCESS' && toTimestampMs(entry.timestamp) >= 0)?.timestamp
        ?? loginHistory.find((entry) => toTimestampMs(entry.timestamp) >= 0)?.timestamp
        ?? null
      )
    : null;

  return {
    id,
    name,
    email,
    phone,
    role,
    status,
    branchId: branchIdRaw,
    branchName,
    lastLoginAt: explicitLastLogin || historyFallbackLogin,
    ...(loginHistory !== undefined ? { loginHistory } : {}),
  };
}

function extractItemsArray(payload: unknown): {
  rawItems: unknown[];
  pagination: JsonRecord | null;
  container: JsonRecord | null;
} {
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) {
    return { rawItems: parsed, pagination: null, container: null };
  }

  const root = asRecord(parsed);
  if (!root) {
    return { rawItems: [], pagination: null, container: null };
  }

  const data = asRecord(parseJsonIfString(root.data ?? root.Data));
  const container = data ?? root;
  const pagination = asRecord(parseJsonIfString(
    container.pagination ?? root.pagination ?? container.meta ?? root.meta,
  ));

  const candidates = [
    root.items,
    root.users,
    data?.items,
    data?.users,
    data?.rows,
    root.rows,
    data?.results,
    root.results,
    root.data,
    root.Data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return { rawItems: candidate, pagination, container };
    }
  }

  const unwrapped = unwrapResourceRows(parsed);
  return { rawItems: unwrapped, pagination, container };
}

export function normalizeUsersListV1Response(
  payload: unknown,
  requestedPage = 1,
  requestedPageSize = DEFAULT_PAGE_SIZE,
): UsersListV1PageResult {
  const { rawItems, pagination, container } = extractItemsArray(payload);
  const items = rawItems
    .map((row) => normalizeUserListV1Item(row))
    .filter((item): item is UserRecord => item !== null);

  const page = readPositiveInt(pagination, ['page', 'currentPage', 'current_page'])
    ?? readPositiveInt(container, ['page', 'currentPage', 'current_page'])
    ?? requestedPage;
  const pageSize = readPositiveInt(pagination, ['pageSize', 'page_size', 'limit'])
    ?? readPositiveInt(container, ['pageSize', 'page_size', 'limit'])
    ?? requestedPageSize;
  const total = readPositiveInt(pagination, ['total', 'totalCount', 'total_count', 'count'])
    ?? readPositiveInt(container, ['total', 'totalCount', 'total_count', 'count'])
    ?? items.length;
  const computedTotalPages = pageSize > 0 ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const totalPages = readPositiveInt(pagination, ['totalPages', 'total_pages', 'pages'])
    ?? readPositiveInt(container, ['totalPages', 'total_pages', 'pages'])
    ?? computedTotalPages;

  return {
    items,
    page: Math.max(1, page),
    pageSize: Math.max(1, pageSize),
    total: Math.max(items.length, total),
    totalPages: Math.max(1, totalPages),
  };
}

export async function fetchUsersListV1Page(
  params: UsersListV1Params = {},
): Promise<UsersListV1PageResult> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.max(1, params.pageSize ?? DEFAULT_PAGE_SIZE);
  const payload = await apiClient.get<unknown>(
    endpoints.users.list({
      page,
      pageSize,
      search: params.search?.trim() || undefined,
      status: params.status?.trim() || undefined,
      role: params.role?.trim() || undefined,
      branch: params.branch?.trim() || undefined,
    }),
    { signal: params.signal },
  );
  return normalizeUsersListV1Response(payload, page, pageSize);
}

export async function fetchUsersListV1(
  params: UsersListV1Params = {},
): Promise<UserRecord[]> {
  const startPage = Math.max(1, params.page ?? 1);
  const pageSize = Math.max(1, params.pageSize ?? DEFAULT_PAGE_SIZE);
  const firstPage = await fetchUsersListV1Page({ ...params, page: startPage, pageSize });

  const byId = new Map<string, UserRecord>();
  for (const user of firstPage.items) {
    byId.set(user.id, user);
  }

  let currentPage = firstPage.page;
  let pagesFetched = 1;
  while (
    pagesFetched < MAX_USERS_LIST_PAGES
    && currentPage < firstPage.totalPages
    && byId.size < firstPage.total
    && firstPage.items.length > 0
  ) {
    currentPage += 1;
    pagesFetched += 1;
    const nextPage = await fetchUsersListV1Page({ ...params, page: currentPage, pageSize });
    if (nextPage.items.length === 0) break;
    let added = 0;
    for (const user of nextPage.items) {
      if (!byId.has(user.id)) {
        added += 1;
      }
      byId.set(user.id, user);
    }
    if (added === 0) break;
  }

  return Array.from(byId.values());
}
