import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import {
  normalizeActionLogsResponse,
  normalizeAuditSummaryResponse,
  normalizeAuditTrailResponse,
} from '@/features/audit/schemas/audit.schema';
import type {
  ActionLogEntry,
  AuditListResult,
  AuditSummary,
  AuditTrailEntry,
} from '@/features/audit/types/audit.types';

export interface AuditListParams {
  limit?: number;
  offset?: number;
}

export interface ActionLogParams extends AuditListParams {
  resourceName?: string;
}

export async function fetchAuditTrail(
  params: AuditListParams = {},
): Promise<AuditListResult<AuditTrailEntry>> {
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;
  const payload = await apiClient.get<unknown>(endpoints.audit.list({ limit, offset }));
  return normalizeAuditTrailResponse(payload, limit, offset);
}

export async function fetchAuditSummary(): Promise<AuditSummary> {
  const payload = await apiClient.get<unknown>(endpoints.audit.summary);
  return normalizeAuditSummaryResponse(payload);
}

export async function fetchAuditEntityHistory(
  resourceName: string,
  resourceId: string,
): Promise<AuditTrailEntry[]> {
  if (!resourceName.trim() || !resourceId.trim() || resourceId.trim() === '—') {
    return [];
  }
  const payload = await apiClient.get<unknown>(endpoints.audit.entity(resourceName.trim(), resourceId.trim()));
  return normalizeAuditTrailResponse(payload, 100, 0).items;
}

export async function fetchActionLogs(
  params: ActionLogParams = {},
): Promise<AuditListResult<ActionLogEntry>> {
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;
  const resourceName = params.resourceName?.trim();
  const path = resourceName && resourceName !== 'ALL'
    ? endpoints.logs.actionsByResource(resourceName, { limit, offset })
    : endpoints.logs.actions({ limit, offset });
  const payload = await apiClient.get<unknown>(path);
  return normalizeActionLogsResponse(payload, limit, offset);
}
