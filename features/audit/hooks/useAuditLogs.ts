'use client';

import { useQuery } from '@tanstack/react-query';

import {
  fetchActionLogs,
  fetchAuditEntityHistory,
  fetchAuditSummary,
  fetchAuditTrail,
} from '@/features/audit/api/audit.api';
import { auditKeys } from '@/lib/query/query-keys';

const CLIENT_AUDIT_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useAuditTrail(limit = 50, offset = 0, enabled = true) {
  return useQuery({
    queryKey: auditKeys.trail(limit, offset),
    queryFn: () => fetchAuditTrail({ limit, offset }),
    enabled,
    staleTime: 30 * 1000,
    gcTime: CLIENT_AUDIT_GC_TIME,
  });
}

export function useAuditSummary(enabled = true) {
  return useQuery({
    queryKey: auditKeys.summary(),
    queryFn: fetchAuditSummary,
    enabled,
    staleTime: 60 * 1000,
    gcTime: CLIENT_AUDIT_GC_TIME,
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
    staleTime: 30 * 1000,
    gcTime: CLIENT_AUDIT_GC_TIME,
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
    staleTime: 60 * 1000,
    gcTime: CLIENT_AUDIT_GC_TIME,
  });
}
