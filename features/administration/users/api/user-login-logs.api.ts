import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isNotFoundError } from '@/lib/api/errors';
import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import type { UserRecord } from '../types/user.types';

export interface UserLoginLogEntry {
  id: string;
  auditId: string;
  action: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'UNKNOWN';
  statusCode: number | null;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  resourceId: string;
  tenantId: string;
  sanghBranch: string;
  branchName: string;
  ipAddress: string;
  userAgent: string;
  summary: string;
}

function readString(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return fallback;
}

function readNumber(record: JsonRecord | null, keys: readonly string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value;
    }
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
  }
  return null;
}

function normalizeOutcome(
  rawOutcome: string,
  statusCode: number | null,
  action: string,
): UserLoginLogEntry['outcome'] {
  const upper = rawOutcome.trim().toUpperCase();
  if (
    upper.includes('FAIL')
    || upper.includes('DENY')
    || upper.includes('ERROR')
    || upper === 'FALSE'
    || action.includes('FAIL')
    || (statusCode !== null && statusCode >= 400)
  ) {
    return 'FAILURE';
  }
  if (
    upper.includes('SUCCESS')
    || upper === 'OK'
    || upper === 'TRUE'
    || (statusCode !== null && statusCode >= 200 && statusCode < 400)
  ) {
    return 'SUCCESS';
  }
  return 'UNKNOWN';
}

function toTimestampMs(value: string | null | undefined): number {
  if (!value) return -1;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : -1;
}

function toTenantMatchKeys(value: string | null | undefined): string[] {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return [];
  const collapsed = trimmed.replace(/\s+/gu, ' ').toLowerCase();
  if (!collapsed || collapsed === 'default') return [];
  const slug = collapsed.replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '');
  const compact = collapsed.replace(/[\s_-]+/gu, '');
  return Array.from(new Set([collapsed, slug, compact].filter(Boolean)));
}

export function normalizeUserLoginLogEntry(input: unknown, index = 0): UserLoginLogEntry | null {
  const rawRecord = asRecord(parseJsonIfString(input));
  if (!rawRecord) return null;

  const inner = asRecord(parseJsonIfString(
    rawRecord.inner_content ?? rawRecord.innerContent ?? rawRecord.content ?? rawRecord.payload,
  ));
  const actor = asRecord(parseJsonIfString(
    rawRecord.actor ?? inner?.actor ?? rawRecord.user ?? inner?.user,
  ));
  const metadata = asRecord(parseJsonIfString(
    rawRecord.metadata ?? inner?.metadata ?? rawRecord.external_content ?? rawRecord.extra_content,
  ));
  const request = asRecord(parseJsonIfString(rawRecord.request ?? inner?.request));
  const branchRecord = asRecord(parseJsonIfString(rawRecord.branch ?? inner?.branch));

  const action = (
    readString(inner, ['action', 'event', 'event_type', 'eventType', 'operation'])
    || readString(rawRecord, ['action', 'event', 'event_type', 'eventType', 'operation', 'Action'])
  ).toUpperCase();
  if (!action || !action.includes('LOGIN')) {
    return null;
  }

  const id = readString(rawRecord, ['id', 'audit_id', 'auditId', 'event_id', 'eventId'])
    || readString(inner, ['id', 'audit_id', 'auditId'])
    || `login-${index + 1}`;
  const auditId = readString(inner, ['auditId', 'audit_id'])
    || readString(rawRecord, ['auditId', 'audit_id'])
    || id;
  const timestamp = readString(inner, ['timestamp', 'created_at', 'createdAt', 'occurred_at', 'occurredAt'])
    || readString(rawRecord, ['timestamp', 'created_at', 'createdAt', 'occurred_at', 'occurredAt', 'time'])
    || '';
  const statusCode = readNumber(inner, ['statusCode', 'status_code'])
    ?? readNumber(rawRecord, ['statusCode', 'status_code']);
  const rawOutcome = readString(inner, ['outcome', 'status', 'result'])
    || readString(rawRecord, ['outcome', 'status', 'result']);
  const outcome = normalizeOutcome(rawOutcome, statusCode, action);

  const actorId = readString(actor, ['userId', 'user_id', 'id'])
    || readString(inner, ['actorId', 'actor_id', 'userId', 'user_id'])
    || readString(rawRecord, ['actorId', 'actor_id', 'userId', 'user_id'])
    || readString(metadata, ['userId', 'user_id']);
  const actorEmail = readString(actor, ['email'])
    || readString(inner, ['actorEmail', 'actor_email', 'userEmail', 'user_email', 'email'])
    || readString(rawRecord, ['actorEmail', 'actor_email', 'userEmail', 'user_email', 'email'])
    || readString(metadata, ['email', 'userEmail', 'user_email']);
  const actorName = readString(actor, ['name', 'full_name', 'fullName', 'username'])
    || readString(inner, ['actorName', 'actor_name', 'userName', 'user_name', 'performedBy', 'performed_by'])
    || readString(rawRecord, ['actorName', 'actor_name', 'userName', 'user_name', 'performedBy', 'performed_by'])
    || readString(actor, ['email'])
    || actorEmail;
  const actorRole = readString(actor, ['role'])
    || readString(inner, ['actorRole', 'actor_role', 'role'])
    || readString(rawRecord, ['actorRole', 'actor_role', 'role']);
  const resourceId = readString(inner, ['resourceId', 'resource_id', 'entityId', 'entity_id'])
    || readString(rawRecord, ['resourceId', 'resource_id', 'entityId', 'entity_id', 'targetId', 'target_id']);

  const sanghBranch = readString(rawRecord, ['sanghBranch', 'sangh_branch'])
    || readString(inner, ['sanghBranch', 'sangh_branch'])
    || readString(actor, ['sanghBranch', 'sangh_branch'])
    || readString(metadata, ['sanghBranch', 'sangh_branch'])
    || readString(actor, ['branch']);
  const tenantId = readString(rawRecord, ['tenantId', 'tenant_id', 'organizationId', 'organization_id'])
    || readString(inner, ['tenantId', 'tenant_id', 'organizationId', 'organization_id'])
    || readString(actor, ['tenantId', 'tenant_id'])
    || readString(metadata, ['tenantId', 'tenant_id']);
  const branchName = readString(actor, ['branchName', 'branch_name', 'branch'])
    || readString(inner, ['branchName', 'branch_name'])
    || readString(branchRecord, ['name'])
    || readString(rawRecord, ['branchName', 'branch_name'])
    || sanghBranch;

  const ipAddress = readString(actor, ['ipAddress', 'ip_address', 'ip'])
    || readString(inner, ['ipAddress', 'ip_address', 'client_ip', 'ip'])
    || readString(rawRecord, ['ipAddress', 'ip_address', 'client_ip', 'ip'])
    || readString(request, ['ipAddress', 'ip_address', 'ip']);
  const userAgent = readString(actor, ['userAgent', 'user_agent'])
    || readString(inner, ['userAgent', 'user_agent'])
    || readString(rawRecord, ['userAgent', 'user_agent'])
    || readString(request, ['userAgent', 'user_agent']);
  const summary = readString(inner, ['summary', 'description', 'message', 'reason'])
    || readString(rawRecord, ['summary', 'description', 'message', 'reason'])
    || `${actorEmail || actorName || 'User'} · ${action}`;

  return {
    id,
    auditId,
    action,
    outcome,
    statusCode,
    timestamp,
    actorId,
    actorName,
    actorEmail,
    actorRole,
    resourceId,
    tenantId,
    sanghBranch,
    branchName,
    ipAddress,
    userAgent,
    summary,
  };
}

function extractRawRows(payload: unknown): unknown[] {
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) {
    return unwrapResourceRows(parsed);
  }
  const root = asRecord(parsed);
  if (!root) return [];
  const data = asRecord(parseJsonIfString(root.data ?? root.Data));
  const candidates = [
    root.items,
    root.logs,
    root.entries,
    root.events,
    root.results,
    data?.items,
    data?.logs,
    data?.entries,
    data?.events,
    data?.results,
    data?.data,
    data?.Data,
    root.data,
    root.Data,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return unwrapResourceRows(candidate);
    }
  }
  return unwrapResourceRows(parsed);
}

export function normalizeUserLoginLogsResponse(payload: unknown): UserLoginLogEntry[] {
  const rows = extractRawRows(payload);
  const deduped = new Map<string, UserLoginLogEntry>();

  rows.forEach((row, index) => {
    const normalized = normalizeUserLoginLogEntry(row, index);
    if (!normalized) return;
    const key = normalized.auditId || normalized.id;
    if (!deduped.has(key)) {
      deduped.set(key, normalized);
    }
  });

  return Array.from(deduped.values()).sort((left, right) => {
    const timeDiff = toTimestampMs(right.timestamp) - toTimestampMs(left.timestamp);
    if (timeDiff !== 0) return timeDiff;

    const leftId = Number(left.id);
    const rightId = Number(right.id);
    if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
      return rightId - leftId;
    }
    return right.id.localeCompare(left.id);
  });
}

export async function fetchTenantUserLoginLogs(
  limit = 200,
  signal?: AbortSignal,
): Promise<UserLoginLogEntry[]> {
  try {
    const payload = await apiClient.get<unknown>(
      endpoints.resources.auditTrail.search('action', 'LOGIN', limit),
      { signal },
    );
    return normalizeUserLoginLogsResponse(payload);
  } catch (error) {
    if (isNotFoundError(error) || (error instanceof Error && /Request failed \(404\)/iu.test(error.message))) {
      return [];
    }
    throw error;
  }
}

export function filterUserLoginLogsForTenant(
  logs: readonly UserLoginLogEntry[],
  scope: {
    tenantId?: string | null;
    sanghBranch?: string | null;
    users?: readonly Pick<UserRecord, 'id' | 'email'>[];
  },
): UserLoginLogEntry[] {
  const allowedTenantKeys = new Set<string>([
    ...toTenantMatchKeys(scope.sanghBranch),
    ...toTenantMatchKeys(scope.tenantId),
  ]);
  const users = scope.users ?? [];
  const tenantUserIds = new Set(users.map((user) => user.id.trim()).filter(Boolean));
  const tenantUserEmails = new Set(users.map((user) => user.email.trim().toLowerCase()).filter(Boolean));

  return logs.filter((log) => {
    const logTenantKeys = [
      ...toTenantMatchKeys(log.sanghBranch),
      ...toTenantMatchKeys(log.tenantId),
    ];

    if (logTenantKeys.length > 0 && allowedTenantKeys.size > 0) {
      return logTenantKeys.some((key) => allowedTenantKeys.has(key));
    }

    if (users.length === 0) {
      return false;
    }

    const actorId = log.actorId.trim();
    const resourceId = log.resourceId.trim();
    const actorEmail = log.actorEmail.trim().toLowerCase();

    return Boolean(
      (actorId && tenantUserIds.has(actorId))
      || (resourceId && resourceId !== '—' && tenantUserIds.has(resourceId))
      || (actorEmail && tenantUserEmails.has(actorEmail)),
    );
  });
}

export function matchLoginLogsForUser(
  user: Pick<UserRecord, 'id' | 'email'>,
  logs: readonly UserLoginLogEntry[],
): UserLoginLogEntry[] {
  const userId = user.id.trim();
  const userEmail = user.email.trim().toLowerCase();

  return logs.filter((log) => {
    const actorId = log.actorId.trim();
    const resourceId = log.resourceId.trim();
    const hasExplicitId = Boolean(actorId) || (Boolean(resourceId) && resourceId !== '—');
    if (hasExplicitId) {
      return (Boolean(actorId) && actorId === userId) || (Boolean(resourceId) && resourceId === userId);
    }
    return Boolean(userEmail) && log.actorEmail.trim().toLowerCase() === userEmail;
  });
}

export function enrichUsersWithLoginLogs<T extends UserRecord>(
  users: readonly T[],
  logs: readonly UserLoginLogEntry[],
): T[] {
  if (logs.length === 0) {
    return [...users];
  }

  return users.map((user) => {
    const matched = matchLoginLogsForUser(user, logs);
    if (matched.length === 0) {
      return user;
    }

    const preferredLog = matched.find((entry) => entry.outcome === 'SUCCESS' && toTimestampMs(entry.timestamp) >= 0)
      ?? matched.find((entry) => toTimestampMs(entry.timestamp) >= 0);
    if (!preferredLog?.timestamp) {
      return user;
    }

    const currentMs = toTimestampMs(user.lastLoginAt);
    const logMs = toTimestampMs(preferredLog.timestamp);
    if (logMs > currentMs) {
      return {
        ...user,
        lastLoginAt: preferredLog.timestamp,
      };
    }

    return user;
  });
}
