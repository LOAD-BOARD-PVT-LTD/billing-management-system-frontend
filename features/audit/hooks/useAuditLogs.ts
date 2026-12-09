'use client';

import { useQuery } from '@tanstack/react-query';

import {
  fetchActionLogs,
  fetchAuditEntityHistory,
  fetchAuditSummary,
  fetchAuditTrail,
} from '@/features/audit/api/audit.api';
import { auditKeys } from '@/lib/query/query-keys';

export function useAuditTrail(limit = 50, offset = 0, enabled = true) {
  return useQuery({
    queryKey: auditKeys.trail(limit, offset),
    queryFn: () => fetchAuditTrail({ limit, offset }),
    enabled,
  });
}

export function useAuditSummary(enabled = true) {
  return useQuery({
    queryKey: auditKeys.summary(),
    queryFn: fetchAuditSummary,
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
  const canLoad = enabled && Boolean(resourceName.trim()) && Boolean(resourceId.trim()) && resourceId.trim() !== '—';
  return useQuery({
    queryKey: auditKeys.entity(resourceName, resourceId),
    queryFn: () => fetchAuditEntityHistory(resourceName, resourceId),
    enabled: canLoad,
  });
}
