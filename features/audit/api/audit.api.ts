import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/errors';
import { runRequestInterceptors } from '@/lib/api/interceptors';
import { buildApiUrl } from '@/lib/api/request';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import {
  isValidAuditResourceName,
  normalizeActionLogsResponse,
  normalizeAuditSummaryResponse,
  normalizeAuditTrailResponse,
} from '@/features/audit/schemas/audit.schema';
import type {
  ActionLogEntry,
  AuditListResult,
  AuditSummary,
  AuditTrailEntry,
  AuditTrailFilters,
} from '@/features/audit/types/audit.types';

export interface AuditListParams extends AuditTrailFilters {
  limit?: number;
  offset?: number;
}

export interface ActionLogParams {
  limit?: number;
  offset?: number;
  resourceName?: string;
}

export interface AuditSummaryParams {
  branch?: string;
  from?: string;
  to?: string;
}

export function parseTotalCountHeader(headers: Headers | null | undefined): number | null {
  const raw = headers?.get?.('x-total-count')?.trim();
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : null;
}

async function fetchJsonWithTotalHeader(
  path: string,
): Promise<{ payload: unknown; totalCount: number | null }> {
  const intercepted = await runRequestInterceptors({
    path,
    url: buildApiUrl(path),
    init: {
      method: 'GET',
      headers: { Accept: 'application/json' },
    },
  });

  const response = await authenticatedFetch(intercepted.url, intercepted.init);
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let message = body;
    let code: string | undefined;
    let parsedPayload: unknown;
    try {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      parsedPayload = parsed;
      const errObj = parsed.error && typeof parsed.error === 'object'
        ? (parsed.error as Record<string, unknown>)
        : null;
      code = typeof errObj?.code === 'string'
        ? errObj.code
        : typeof parsed.code === 'string'
          ? parsed.code
          : undefined;
      message = (typeof errObj?.message === 'string' && errObj.message)
        || (typeof parsed.message === 'string' && parsed.message)
        || (typeof parsed.detail === 'string' && parsed.detail)
        || body;
    } catch {
      // Keep original text if not JSON.
    }
    throw new ApiError(
      `Request failed (${response.status})${message ? `: ${message.slice(0, 300)}` : ''}`,
      response.status,
      message || undefined,
      code,
      parsedPayload,
    );
  }

  const totalCount = parseTotalCountHeader(response.headers);
  const text = await response.text();
  if (!text) {
    return { payload: undefined, totalCount };
  }
  try {
    return { payload: JSON.parse(text) as unknown, totalCount };
  } catch {
    return { payload: text, totalCount };
  }
}

function cleanFilterValue(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL') return undefined;
  return trimmed;
}

export async function fetchAuditTrail(
  params: AuditListParams = {},
): Promise<AuditListResult<AuditTrailEntry>> {
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;
  const queryParams: Record<string, string | number | undefined> = {
    limit,
    offset,
    category: cleanFilterValue(params.category),
    action: cleanFilterValue(params.action),
    outcome: cleanFilterValue(params.outcome),
    resource: cleanFilterValue(params.resource),
    actor: cleanFilterValue(params.actor),
    branch: cleanFilterValue(params.branch),
    search: cleanFilterValue(params.search),
    from: cleanFilterValue(params.from),
    to: cleanFilterValue(params.to),
  };
  const { payload, totalCount } = await fetchJsonWithTotalHeader(endpoints.audit.list(queryParams));
  return normalizeAuditTrailResponse(payload, limit, offset, totalCount);
}

export async function fetchAuditSummary(params?: AuditSummaryParams): Promise<AuditSummary> {
  const query = new URLSearchParams();
  const branch = cleanFilterValue(params?.branch);
  const from = cleanFilterValue(params?.from);
  const to = cleanFilterValue(params?.to);
  if (branch) query.set('branch', branch);
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  const qs = query.toString();
  const path = qs ? `${endpoints.audit.summary}?${qs}` : endpoints.audit.summary;
  const payload = await apiClient.get<unknown>(path);
  return normalizeAuditSummaryResponse(payload);
}

export async function fetchAuditEntityHistory(
  resourceName: string,
  resourceId: string,
): Promise<AuditTrailEntry[]> {
  const trimmedResource = resourceName.trim();
  const trimmedId = resourceId.trim();
  if (!isValidAuditResourceName(trimmedResource) || !trimmedId || trimmedId === '—') {
    return [];
  }
  const payload = await apiClient.get<unknown>(endpoints.audit.entity(trimmedResource, trimmedId));
  return normalizeAuditTrailResponse(payload, 100, 0).items;
}

export async function fetchActionLogs(
  params: ActionLogParams = {},
): Promise<AuditListResult<ActionLogEntry>> {
  const limit = params.limit ?? 50;
  const offset = params.offset ?? 0;
  const resourceName = cleanFilterValue(params.resourceName);
  const path = resourceName
    ? endpoints.logs.actionsByResource(resourceName, { limit, offset })
    : endpoints.logs.actions({ limit, offset });
  const { payload, totalCount } = await fetchJsonWithTotalHeader(path);
  return normalizeActionLogsResponse(payload, limit, offset, totalCount);
}
