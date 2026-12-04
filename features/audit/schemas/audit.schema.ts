import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import type {
  ActionLogEntry,
  AuditListResult,
  AuditSummary,
  AuditSummaryCount,
  AuditTrailEntry,
} from '@/features/audit/types/audit.types';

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

function extractNestedContent(record: JsonRecord): {
  root: JsonRecord;
  content: JsonRecord | null;
  metadata: Record<string, unknown> | undefined;
} {
  const inner = asRecord(parseJsonIfString(
    record.inner_content ?? record.innerContent ?? record.content ?? record.payload ?? record.details,
  ));
  const metadata = asRecord(parseJsonIfString(
    record.metadata ?? inner?.metadata ?? record.extra_content ?? record.external_content,
  )) ?? undefined;
  return { root: record, content: inner, metadata };
}

function extractRowsAndTotal(payload: unknown): {
  rows: JsonRecord[];
  explicitTotal: number | null;
} {
  const parsed = parseJsonIfString(payload);
  if (Array.isArray(parsed)) {
    return {
      rows: unwrapResourceRows(parsed),
      explicitTotal: parsed.length,
    };
  }

  const root = asRecord(parsed);
  if (!root) {
    return { rows: [], explicitTotal: 0 };
  }

  const container = asRecord(parseJsonIfString(root.data ?? root.Data));
  const pagination = asRecord(container?.pagination ?? root.pagination ?? root.meta);
  const explicitTotal = readNumber(root, ['total', 'total_count', 'totalCount', 'count'])
    ?? readNumber(container, ['total', 'total_count', 'totalCount', 'count'])
    ?? readNumber(pagination, ['total', 'total_count', 'totalCount']);

  const candidateList = root.items
    ?? root.logs
    ?? root.entries
    ?? root.events
    ?? container?.items
    ?? container?.logs
    ?? container?.entries
    ?? container?.events
    ?? container?.data
    ?? container?.Data
    ?? root.data
    ?? root.Data;

  const rows = unwrapResourceRows(
    Array.isArray(candidateList) ? candidateList : parsed,
  );

  return { rows, explicitTotal };
}

export function normalizeAuditTrailEntry(input: unknown, index = 0): AuditTrailEntry {
  const rawRecord = asRecord(parseJsonIfString(input)) ?? {};
  const { content, metadata } = extractNestedContent(rawRecord);
  const actorRecord = asRecord(rawRecord.actor ?? content?.actor ?? rawRecord.user ?? content?.user);
  const branchRecord = asRecord(rawRecord.branch ?? content?.branch);

  const id = readString(rawRecord, ['id', 'audit_id', 'auditId', 'event_id', 'eventId'])
    || readString(content, ['id', 'audit_id', 'auditId'])
    || `audit-${index + 1}`;
  const action = (
    readString(rawRecord, ['action', 'event', 'event_type', 'eventType', 'operation', 'Action'])
    || readString(content, ['action', 'event', 'event_type', 'eventType', 'operation'])
    || 'UNKNOWN'
  ).toUpperCase();
  const resourceName = readString(rawRecord, [
    'resource_name', 'resourceName', 'entity_type', 'entityType', 'resource', 'ResourceName',
  ]) || readString(content, ['resource_name', 'resourceName', 'entity_type', 'entityType', 'resource']) || 'Unknown';
  const resourceId = readString(rawRecord, [
    'resource_id', 'resourceId', 'entity_id', 'entityId', 'target_id', 'targetId', 'ResourceId',
  ]) || readString(content, ['resource_id', 'resourceId', 'entity_id', 'entityId']) || '—';

  const actorName = readString(rawRecord, ['actor_name', 'actorName', 'user_name', 'userName', 'username', 'performed_by', 'performedBy'])
    || readString(actorRecord, ['name', 'full_name', 'fullName', 'username', 'email'])
    || readString(content, ['actor_name', 'actorName', 'user_name', 'performed_by'])
    || 'System';
  const actorEmail = readString(rawRecord, ['actor_email', 'actorEmail', 'user_email', 'userEmail', 'email'])
    || readString(actorRecord, ['email'])
    || readString(content, ['actor_email', 'user_email']);
  const actorRole = readString(rawRecord, ['actor_role', 'actorRole', 'role'])
    || readString(actorRecord, ['role'])
    || readString(content, ['actor_role', 'role']);
  const actorId = readString(rawRecord, ['actor_id', 'actorId', 'user_id', 'userId'])
    || readString(actorRecord, ['id', 'user_id', 'userId'])
    || readString(content, ['actor_id', 'user_id']);
  const tenantId = readString(rawRecord, ['tenant_id', 'tenantId', 'organization_id', 'organizationId'])
    || readString(content, ['tenant_id', 'tenantId']);
  const branchId = readString(rawRecord, ['branch_id', 'branchId'])
    || readString(branchRecord, ['id'])
    || readString(content, ['branch_id', 'branchId']);
  const branchName = readString(rawRecord, ['branch_name', 'branchName'])
    || readString(branchRecord, ['name'])
    || readString(content, ['branch_name', 'branchName']);
  const ipAddress = readString(rawRecord, ['ip_address', 'ipAddress', 'client_ip', 'ip'])
    || readString(content, ['ip_address', 'ipAddress']);
  const timestamp = readString(rawRecord, ['created_at', 'createdAt', 'timestamp', 'occurred_at', 'occurredAt', 'time'])
    || readString(content, ['created_at', 'createdAt', 'timestamp'])
    || '';
  const summary = readString(rawRecord, ['summary', 'description', 'message', 'reason'])
    || readString(content, ['summary', 'description', 'message', 'reason'])
    || `${action} on ${resourceName} (${resourceId})`;

  const before = parseJsonIfString(
    rawRecord.before ?? rawRecord.old_value ?? rawRecord.oldValue ?? rawRecord.previous ?? content?.before ?? content?.old_value,
  );
  const after = parseJsonIfString(
    rawRecord.after ?? rawRecord.new_value ?? rawRecord.newValue ?? rawRecord.current ?? content?.after ?? content?.new_value,
  );

  return {
    id,
    action,
    resourceName,
    resourceId,
    actorName,
    actorEmail,
    actorRole,
    actorId,
    tenantId,
    branchId,
    branchName,
    ipAddress,
    timestamp,
    summary,
    ...(before !== undefined && before !== null ? { before } : {}),
    ...(after !== undefined && after !== null ? { after } : {}),
    ...(metadata ? { metadata } : {}),
    raw: rawRecord,
  };
}

export function normalizeActionLogEntry(input: unknown, index = 0): ActionLogEntry {
  const rawRecord = asRecord(parseJsonIfString(input)) ?? {};
  const { content, metadata } = extractNestedContent(rawRecord);
  const actorRecord = asRecord(rawRecord.actor ?? rawRecord.user ?? content?.user);

  const id = readString(rawRecord, ['id', 'log_id', 'logId', 'action_id'])
    || readString(content, ['id', 'log_id'])
    || `action-${index + 1}`;
  const action = (
    readString(rawRecord, ['action', 'action_type', 'actionType', 'method', 'operation', 'Action'])
    || readString(content, ['action', 'action_type', 'operation'])
    || 'ACTION'
  ).toUpperCase();
  const resourceName = readString(rawRecord, ['resource_name', 'resourceName', 'resource', 'entity'])
    || readString(content, ['resource_name', 'resourceName', 'resource'])
    || 'System';
  const resourceId = readString(rawRecord, ['resource_id', 'resourceId', 'entity_id', 'entityId'])
    || readString(content, ['resource_id', 'resourceId'])
    || '—';
  const actorName = readString(rawRecord, ['actor_name', 'actorName', 'user_name', 'userName', 'performed_by', 'performedBy'])
    || readString(actorRecord, ['name', 'username', 'email'])
    || readString(content, ['actor_name', 'performed_by'])
    || 'System';
  const actorId = readString(rawRecord, ['actor_id', 'actorId', 'user_id', 'userId'])
    || readString(actorRecord, ['id', 'user_id'])
    || readString(content, ['actor_id', 'user_id']);
  const status = (
    readString(rawRecord, ['status', 'outcome', 'result', 'level'])
    || readString(content, ['status', 'outcome'])
    || 'SUCCESS'
  ).toUpperCase();
  const message = readString(rawRecord, ['message', 'description', 'summary', 'detail', 'error'])
    || readString(content, ['message', 'description', 'summary'])
    || `${action} · ${resourceName}`;
  const timestamp = readString(rawRecord, ['created_at', 'createdAt', 'timestamp', 'occurred_at', 'time'])
    || readString(content, ['created_at', 'timestamp'])
    || '';

  return {
    id,
    action,
    resourceName,
    resourceId,
    actorName,
    actorId,
    status,
    message,
    timestamp,
    ...(metadata ? { metadata } : {}),
    raw: rawRecord,
  };
}

export function normalizeAuditTrailResponse(
  payload: unknown,
  limit = 50,
  offset = 0,
): AuditListResult<AuditTrailEntry> {
  const { rows, explicitTotal } = extractRowsAndTotal(payload);
  const items = rows.map((row, index) => normalizeAuditTrailEntry(row, offset + index));
  const fallbackTotal = items.length >= limit ? offset + items.length + 1 : offset + items.length;
  return {
    items,
    total: explicitTotal ?? fallbackTotal,
    limit,
    offset,
  };
}

export function normalizeActionLogsResponse(
  payload: unknown,
  limit = 50,
  offset = 0,
): AuditListResult<ActionLogEntry> {
  const { rows, explicitTotal } = extractRowsAndTotal(payload);
  const items = rows.map((row, index) => normalizeActionLogEntry(row, offset + index));
  const fallbackTotal = items.length >= limit ? offset + items.length + 1 : offset + items.length;
  return {
    items,
    total: explicitTotal ?? fallbackTotal,
    limit,
    offset,
  };
}

function normalizeCountList(value: unknown): AuditSummaryCount[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) => {
        const record = asRecord(entry);
        if (!record) return null;
        const label = readString(record, ['action', 'resource', 'resource_name', 'resourceName', 'label', 'name', 'key']);
        const count = readNumber(record, ['count', 'total', 'events']) ?? 0;
        return label ? { label, count } : null;
      })
      .filter((entry): entry is AuditSummaryCount => entry !== null);
  }

  const record = asRecord(value);
  if (!record) return [];
  return Object.entries(record)
    .map(([label, rawCount]) => {
      const count = typeof rawCount === 'number'
        ? rawCount
        : typeof rawCount === 'string'
          ? Number(rawCount)
          : NaN;
      return label && Number.isFinite(count) ? { label, count } : null;
    })
    .filter((entry): entry is AuditSummaryCount => entry !== null);
}

export function normalizeAuditSummaryResponse(payload: unknown): AuditSummary {
  const parsed = parseJsonIfString(payload);
  const root = asRecord(parsed);
  const data = asRecord(parseJsonIfString(root?.data ?? root?.Data ?? root?.summary)) ?? root;

  const byAction = normalizeCountList(
    data?.by_action ?? data?.byAction ?? data?.actions ?? data?.action_counts,
  );
  const byResource = normalizeCountList(
    data?.by_resource ?? data?.byResource ?? data?.resources ?? data?.resource_counts,
  );

  const totalFromActions = byAction.reduce((sum, item) => sum + item.count, 0);

  return {
    totalEvents: readNumber(data, ['total_events', 'totalEvents', 'total', 'total_audits', 'count']) ?? totalFromActions,
    todayEvents: readNumber(data, ['today_events', 'todayEvents', 'today', 'last_24h']) ?? 0,
    uniqueActors: readNumber(data, ['unique_actors', 'uniqueActors', 'actors_count', 'actorsCount']) ?? 0,
    uniqueResources: readNumber(data, ['unique_resources', 'uniqueResources', 'resources_count', 'resourcesCount'])
      ?? byResource.length,
    byAction,
    byResource,
  };
}
