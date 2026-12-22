import {
  asRecord,
  parseJsonIfString,
  unwrapResourceRows,
  type JsonRecord,
} from '@/lib/api/resource-utils';
import type {
  ActionLogEntry,
  AuditFieldChange,
  AuditListResult,
  AuditRequestContext,
  AuditSummary,
  AuditSummaryCount,
  AuditTrailEntry,
} from '@/features/audit/types/audit.types';

/**
 * Exact ResourceName enum variants accepted by GET /api/v1/audit/entity/{resource_name}/{resource_id}.
 */
export const VALID_AUDIT_RESOURCE_NAMES: ReadonlySet<string> = new Set([
  'vehicleresource',
  'userresource',
  'billresource',
  'memberresource',
  'reportresource',
  'settingresource',
  'permissionresource',
  'cacheresource',
  'vehiclecategoryresource',
  'billingruleresource',
  'billingentityresource',
  'branchresource',
  'actionlogsresource',
  'audittrailresource',
  'vehiclehistoryresource',
  'fileresource',
  'archivedbillresource',
]);

export function isValidAuditResourceName(resourceName: string): boolean {
  const normalized = resourceName.trim().toLowerCase();
  return Boolean(normalized) && VALID_AUDIT_RESOURCE_NAMES.has(normalized);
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

function readBoolean(record: JsonRecord | null, keys: readonly string[]): boolean | null {
  if (!record) return null;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'string') {
      const lower = value.trim().toLowerCase();
      if (lower === 'true') return true;
      if (lower === 'false') return false;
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
      explicitTotal: null,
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

function parseFieldChanges(value: unknown): AuditFieldChange[] {
  const parsed = parseJsonIfString(value);
  if (!Array.isArray(parsed)) return [];
  const changes: AuditFieldChange[] = [];
  for (const item of parsed) {
    const record = asRecord(item);
    if (!record) continue;
    const path = readString(record, ['path', 'field', 'key']);
    if (!path) continue;
    const changeType = (
      readString(record, ['changeType', 'change_type', 'type', 'op'])
      || 'MODIFIED'
    ).toUpperCase();
    const hasOld = 'oldValue' in record || 'old_value' in record;
    const hasNew = 'newValue' in record || 'new_value' in record;
    const oldValue = 'oldValue' in record ? record.oldValue : record.old_value;
    const newValue = 'newValue' in record ? record.newValue : record.new_value;
    changes.push({
      path,
      changeType,
      ...(hasOld && oldValue !== undefined ? { oldValue } : {}),
      ...(hasNew && newValue !== undefined ? { newValue } : {}),
    });
  }
  return changes;
}

function parseRequestContext(
  rawRecord: JsonRecord,
  content: JsonRecord | null,
): AuditRequestContext | undefined {
  const requestRecord = asRecord(parseJsonIfString(rawRecord.request ?? content?.request));
  const method = readString(requestRecord, ['method'])
    || readString(rawRecord, ['method', 'http_method', 'httpMethod']);
  const path = readString(requestRecord, ['path', 'uri', 'url'])
    || readString(rawRecord, ['request_path', 'requestPath']);
  const requestId = readString(requestRecord, ['requestId', 'request_id', 'id'])
    || readString(rawRecord, ['requestId', 'request_id']);
  const durationMs = readNumber(requestRecord, ['durationMs', 'duration_ms', 'elapsedMs', 'elapsed_ms'])
    ?? readNumber(rawRecord, ['durationMs', 'duration_ms']);

  if (!method && !path && !requestId && durationMs === null) {
    return undefined;
  }

  return {
    ...(method ? { method: method.toUpperCase() } : {}),
    ...(path ? { path } : {}),
    ...(requestId ? { requestId } : {}),
    ...(durationMs !== null ? { durationMs } : {}),
  };
}

function deriveActionStatus(
  explicitStatus: string,
  success: boolean | null,
  statusCode: number | null,
): string {
  if (explicitStatus) {
    return explicitStatus.toUpperCase();
  }
  if (success === false) {
    if (statusCode !== null && statusCode >= 500) {
      return `ERROR (${statusCode})`;
    }
    if (statusCode !== null) {
      return `FAILED (${statusCode})`;
    }
    return 'FAILED';
  }
  if (success === true) {
    return 'SUCCESS';
  }
  if (statusCode !== null) {
    if (statusCode >= 500) return `ERROR (${statusCode})`;
    if (statusCode >= 400) return `FAILED (${statusCode})`;
    if (statusCode >= 200 && statusCode < 300) return 'SUCCESS';
    return `HTTP ${statusCode}`;
  }
  return 'UNKNOWN';
}

export function normalizeAuditTrailEntry(input: unknown, index = 0): AuditTrailEntry {
  const rawRecord = asRecord(parseJsonIfString(input)) ?? {};
  const { content, metadata } = extractNestedContent(rawRecord);
  const actorRecord = asRecord(parseJsonIfString(rawRecord.actor ?? content?.actor ?? rawRecord.user ?? content?.user));
  const branchRecord = asRecord(parseJsonIfString(rawRecord.branch ?? content?.branch));

  const id = readString(rawRecord, ['id', 'audit_id', 'auditId', 'event_id', 'eventId'])
    || readString(content, ['id', 'audit_id', 'auditId'])
    || `audit-${index + 1}`;
  const category = (
    readString(rawRecord, ['category', 'Category'])
    || readString(content, ['category'])
    || ''
  ).toUpperCase();
  const action = (
    readString(rawRecord, ['action', 'event', 'event_type', 'eventType', 'operation', 'Action'])
    || readString(content, ['action', 'event', 'event_type', 'eventType', 'operation'])
    || 'UNKNOWN'
  ).toUpperCase();
  const statusCode = readNumber(rawRecord, ['statusCode', 'status_code', 'httpStatus', 'http_status'])
    ?? readNumber(content, ['statusCode', 'status_code']);
  const outcome = (
    readString(rawRecord, ['outcome', 'Outcome', 'result'])
    || readString(content, ['outcome', 'result'])
    || (statusCode !== null
      ? (statusCode >= 200 && statusCode < 300
        ? 'SUCCESS'
        : statusCode === 401 || statusCode === 403
          ? 'DENIED'
          : 'FAILURE')
      : '')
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
    || readString(actorRecord, ['branch', 'branchName', 'branch_name', 'sanghBranch', 'sangh_branch'])
    || readString(branchRecord, ['name'])
    || readString(content, ['branch_name', 'branchName', 'branch']);
  const ipAddress = readString(rawRecord, ['ip_address', 'ipAddress', 'client_ip', 'ip'])
    || readString(actorRecord, ['ipAddress', 'ip_address', 'client_ip', 'ip'])
    || readString(content, ['ip_address', 'ipAddress']);
  const timestamp = readString(rawRecord, ['created_at', 'createdAt', 'timestamp', 'occurred_at', 'occurredAt', 'time'])
    || readString(content, ['created_at', 'createdAt', 'timestamp'])
    || '';
  const summary = readString(rawRecord, ['summary', 'description', 'message', 'reason'])
    || readString(content, ['summary', 'description', 'message', 'reason'])
    || `${action} on ${resourceName} (${resourceId})`;

  const request = parseRequestContext(rawRecord, content);

  const before = parseJsonIfString(
    rawRecord.beforeState
      ?? rawRecord.before_state
      ?? rawRecord.before
      ?? rawRecord.old_value
      ?? rawRecord.oldValue
      ?? rawRecord.previous
      ?? content?.beforeState
      ?? content?.before_state
      ?? content?.before
      ?? content?.old_value,
  );
  const after = parseJsonIfString(
    rawRecord.afterState
      ?? rawRecord.after_state
      ?? rawRecord.after
      ?? rawRecord.new_value
      ?? rawRecord.newValue
      ?? rawRecord.current
      ?? content?.afterState
      ?? content?.after_state
      ?? content?.after
      ?? content?.new_value,
  );
  const changes = parseFieldChanges(rawRecord.changes ?? content?.changes);

  return {
    id,
    category,
    action,
    outcome,
    statusCode,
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
    ...(request ? { request } : {}),
    ...(before !== undefined && before !== null ? { before } : {}),
    ...(after !== undefined && after !== null ? { after } : {}),
    changes,
    ...(metadata ? { metadata } : {}),
    raw: rawRecord,
  };
}

export function normalizeActionLogEntry(input: unknown, index = 0): ActionLogEntry {
  const rawRecord = asRecord(parseJsonIfString(input)) ?? {};
  const { content, metadata } = extractNestedContent(rawRecord);
  const actorRecord = asRecord(parseJsonIfString(rawRecord.actor ?? rawRecord.user ?? content?.user));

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
    || '';
  const actorName = readString(rawRecord, ['actor_name', 'actorName', 'user_name', 'userName', 'performed_by', 'performedBy'])
    || readString(actorRecord, ['name', 'username', 'email'])
    || readString(content, ['actor_name', 'performed_by'])
    || 'System';
  const actorId = readString(rawRecord, ['actor_id', 'actorId', 'user_id', 'userId'])
    || readString(actorRecord, ['id', 'user_id'])
    || readString(content, ['actor_id', 'user_id']);
  const role = readString(rawRecord, ['role', 'actor_role', 'actorRole'])
    || readString(actorRecord, ['role'])
    || readString(content, ['role', 'actor_role', 'actorRole']);
  const statusCode = readNumber(rawRecord, ['status_code', 'statusCode', 'http_status', 'httpStatus'])
    ?? readNumber(content, ['status_code', 'statusCode']);
  const success = readBoolean(rawRecord, ['success']) ?? readBoolean(content, ['success']);
  const durationMs = readNumber(rawRecord, ['duration_ms', 'durationMs', 'elapsed_ms', 'elapsedMs'])
    ?? readNumber(content, ['duration_ms', 'durationMs']);
  const explicitStatus = readString(rawRecord, ['status', 'outcome', 'result', 'level'])
    || readString(content, ['status', 'outcome']);
  const status = deriveActionStatus(explicitStatus, success, statusCode);
  const message = readString(rawRecord, ['details', 'detail', 'message', 'description', 'summary', 'error'])
    || readString(content, ['details', 'detail', 'message', 'description', 'summary'])
    || `${action} · ${resourceName}`;
  const timestamp = readString(rawRecord, [
    'performed_at', 'performedAt', 'created_at', 'createdAt', 'timestamp', 'occurred_at', 'time',
  ])
    || readString(content, ['performed_at', 'performedAt', 'created_at', 'timestamp'])
    || '';

  return {
    id,
    action,
    resourceName,
    resourceId,
    actorName,
    actorId,
    role,
    status,
    statusCode,
    success,
    durationMs,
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
  headerTotal: number | null = null,
): AuditListResult<AuditTrailEntry> {
  const { rows, explicitTotal } = extractRowsAndTotal(payload);
  const items = rows.map((row, index) => normalizeAuditTrailEntry(row, offset + index));
  const fallbackTotal = items.length >= limit ? offset + items.length + 1 : offset + items.length;
  return {
    items,
    total: explicitTotal ?? headerTotal ?? (Array.isArray(parseJsonIfString(payload)) ? items.length : fallbackTotal),
    limit,
    offset,
  };
}

export function normalizeActionLogsResponse(
  payload: unknown,
  limit = 50,
  offset = 0,
  headerTotal: number | null = null,
): AuditListResult<ActionLogEntry> {
  const { rows, explicitTotal } = extractRowsAndTotal(payload);
  const items = rows.map((row, index) => normalizeActionLogEntry(row, offset + index));
  const fallbackTotal = headerTotal
    ?? (items.length >= limit ? offset + items.length + 1 : offset + items.length);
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
        const label = readString(record, [
          'category', 'outcome', 'action', 'resource', 'resource_name', 'resourceName', 'label', 'name', 'key',
        ]);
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

  const byCategory = normalizeCountList(
    data?.byCategory ?? data?.by_category ?? data?.categories ?? data?.category_counts,
  );
  const byAction = normalizeCountList(
    data?.byAction ?? data?.by_action ?? data?.actions ?? data?.action_counts,
  );
  const byOutcome = normalizeCountList(
    data?.byOutcome ?? data?.by_outcome ?? data?.outcomes ?? data?.outcome_counts,
  );
  const byResource = normalizeCountList(
    data?.byResource ?? data?.by_resource ?? data?.resources ?? data?.resource_counts,
  );

  const totalFromActions = byAction.reduce((sum, item) => sum + item.count, 0);
  const totalCount = readNumber(data, [
    'totalEntries', 'total_entries', 'total_events', 'totalEvents', 'total', 'total_audits', 'count',
  ]) ?? totalFromActions;
  const latestTimestamp = readString(data, ['latestTimestamp', 'latest_timestamp']) || null;

  return {
    totalEvents: totalCount,
    totalEntries: totalCount,
    todayEvents: readNumber(data, ['todayEvents', 'today_events', 'today', 'last_24h']) ?? 0,
    uniqueActors: readNumber(data, ['uniqueActors', 'unique_actors', 'actors_count', 'actorsCount']) ?? 0,
    uniqueResources: readNumber(data, ['uniqueResources', 'unique_resources', 'resources_count', 'resourcesCount'])
      ?? byResource.length,
    byCategory,
    byAction,
    byOutcome,
    byResource,
    latestTimestamp,
  };
}
