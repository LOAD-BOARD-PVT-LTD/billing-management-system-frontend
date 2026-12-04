'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  fetchMembersCounts,
  fetchMembersProjectedList,
  type MembersCountsResult,
  type MembersProjectedListPage,
  type MembersProjectedListParams,
} from '@/features/members/api/members-projected.api';
import { memberKeys } from '@/lib/query/member-keys';

const MEMBERS_PROJECTED_GC_TIME = typeof window === 'undefined' ? Infinity : 10 * 60 * 1000;

export function useMembersCounts(fiscalYear?: string, enabled = true) {
  return useQuery<MembersCountsResult | null>({
    queryKey: memberKeys.counts(fiscalYear),
    queryFn: ({ signal }) => fetchMembersCounts(fiscalYear, signal),
    enabled,
    staleTime: 60 * 1000,
    gcTime: MEMBERS_PROJECTED_GC_TIME,
    retry: false,
  });
}

export function useMembersProjectedList(
  params: MembersProjectedListParams = {},
  enabled = true,
) {
  return useQuery<MembersProjectedListPage | null>({
    queryKey: memberKeys.projectedList(params),
    queryFn: ({ signal }) => fetchMembersProjectedList(params, signal),
    enabled,
    staleTime: 30 * 1000,
    gcTime: MEMBERS_PROJECTED_GC_TIME,
    placeholderData: keepPreviousData,
    retry: false,
  });
}
