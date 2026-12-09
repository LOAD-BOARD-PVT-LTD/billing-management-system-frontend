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

export function useMembersCounts(fiscalYear?: string, enabled = true) {
  return useQuery<MembersCountsResult | null>({
    queryKey: memberKeys.counts(fiscalYear),
    queryFn: ({ signal }) => fetchMembersCounts(fiscalYear, signal),
    enabled,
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
    placeholderData: keepPreviousData,
    retry: false,
  });
}
