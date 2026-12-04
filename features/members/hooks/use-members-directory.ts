'use client';

import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';

import {
  fetchMembersByCategory,
  fetchMembersSummary,
  type MemberDirectoryCategoryResult,
  type MemberDirectorySummary,
  type MemberDirectoryTab,
} from '@/features/members/api/members-directory.api';
import type { MemberTab } from '@/features/members/components/MembersTabs';
import { memberKeys } from '@/lib/query/member-keys';

const MEMBERS_DIRECTORY_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

const EMPTY_SUMMARY: MemberDirectorySummary = {
  counts: {},
  records: null,
  vehicleIdentifiers: null,
};

const EMPTY_CATEGORY: MemberDirectoryCategoryResult = {
  count: null,
  records: null,
  vehicleIdentifiers: null,
};

export function useMembersDirectory(options: {
  tab: MemberTab;
  fiscalYear?: string;
  enabled?: boolean;
}) {
  const { tab, fiscalYear, enabled = true } = options;
  const normalizedFy = fiscalYear?.trim() || undefined;
  const isDirectoryTab = tab !== 'blacklisted';

  const summaryQuery = useQuery({
    queryKey: memberKeys.summary(normalizedFy),
    queryFn: ({ signal }) => fetchMembersSummary(normalizedFy, signal),
    enabled,
    staleTime: 60_000,
    gcTime: MEMBERS_DIRECTORY_GC_TIME,
  });

  const categoryQuery = useQuery({
    queryKey: memberKeys.category(tab, normalizedFy),
    queryFn: ({ signal }) => fetchMembersByCategory(tab as MemberDirectoryTab, normalizedFy, signal),
    enabled: enabled && isDirectoryTab,
    staleTime: 60_000,
    gcTime: MEMBERS_DIRECTORY_GC_TIME,
  });

  const reload = useCallback(async () => {
    await Promise.all([
      summaryQuery.refetch(),
      isDirectoryTab ? categoryQuery.refetch() : Promise.resolve(),
    ]);
  }, [categoryQuery, isDirectoryTab, summaryQuery]);

  return {
    summary: summaryQuery.data ?? EMPTY_SUMMARY,
    category: isDirectoryTab ? (categoryQuery.data ?? EMPTY_CATEGORY) : EMPTY_CATEGORY,
    isLoading: summaryQuery.isLoading || (isDirectoryTab && categoryQuery.isLoading),
    reload,
  };
}
