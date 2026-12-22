'use client';

import { useQuery } from '@tanstack/react-query';

import {
  fetchActionLogs,
  fetchAuditEntityHistory,
  fetchAuditSummary,
  fetchAuditTrail,
  type AuditSummaryParams,
} from '@/features/audit/api/audit.api';
import { isValidAuditResourceName } from '@/features/audit/schemas/audit.schema';
import type { AuditTrailFilters } from '@/features/audit/types/audit.types';
import { auditKeys } from '@/lib/query/query-keys';

export function useAuditTrail(
  limit = 50,
  offset = 0,
  enabled = true,
  filters?: AuditTrailFilters,
) {
  const hasFilters = Boolean(filters && Object.values(filters).some((v) => v?.trim()));
  return useQuery({
    queryKey: hasFilters
      ? [...auditKeys.trail(limit, offset), filters]
      : auditKeys.trail(limit, offset),
    queryFn: () => fetchAuditTrail({ limit, offset, ...filters }),
    enabled,
  });
}

export function useAuditSummary(enabled = true, params?: AuditSummaryParams) {
  const hasParams = Boolean(params && (params.branch?.trim() || params.from?.trim() || params.to?.trim()));
  return useQuery({
    queryKey: hasParams ? [...auditKeys.summary(), params] : auditKeys.summary(),
    queryFn: () => fetchAuditSummary(params),
    enabled,
  });
}

export function useActionLogs(
  resourceName = 'ALL',
  limit = 50,
  offset = 0,
  enabled = true,
) {
  return useQuery({
    queryKey: auditKeys.actions(resourceName, limit, offset),
    queryFn: () => fetchActionLogs({ resourceName, limit, offset }),
    enabled,
  });
}

export function useAuditEntityHistory(
  resourceName: string,
  resourceId: string,
  enabled = false,
) {
  const trimmedResource = resourceName.trim();
  const trimmedId = resourceId.trim();
  const canLoad = (
    enabled
    && isValidAuditResourceName(trimmedResource)
    && Boolean(trimmedId)
    && trimmedId !== '—'
  );
  return useQuery({
    queryKey: auditKeys.entity(trimmedResource, trimmedId),
    queryFn: () => fetchAuditEntityHistory(trimmedResource, trimmedId),
    enabled: canLoad,
  });
}
