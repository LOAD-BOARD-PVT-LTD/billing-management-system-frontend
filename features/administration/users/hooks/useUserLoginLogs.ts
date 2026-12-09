'use client';

import { useQuery } from '@tanstack/react-query';

import { isForbiddenError } from '@/lib/api/errors';
import { auditKeys } from '@/lib/query/query-keys';
import {
  fetchTenantUserLoginLogs,
  type UserLoginLogEntry,
} from '../api/user-login-logs.api';

const EMPTY_LOGIN_LOGS: UserLoginLogEntry[] = [];

export function useUserLoginLogs({
  tenantScope,
  enabled = true,
  limit = 200,
}: {
  tenantScope: string;
  enabled?: boolean;
  limit?: number;
}) {
  const normalizedScope = tenantScope.trim();
  const query = useQuery({
    queryKey: auditKeys.loginLogs(normalizedScope, limit),
    queryFn: ({ signal }) => fetchTenantUserLoginLogs(limit, signal),
    enabled: Boolean(enabled && normalizedScope),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const isForbidden = Boolean(
    query.error
    && (
      isForbiddenError(query.error)
      || (query.error instanceof Error && /Request failed \(403\)/iu.test(query.error.message))
    ),
  );

  return {
    logs: query.data ?? EMPTY_LOGIN_LOGS,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isForbidden,
    error: query.error instanceof Error && !isForbidden ? query.error.message : null,
    reload: () => query.refetch(),
  };
}
