'use client';

import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { searchTqmsVehicleMatches } from '../../vehicle/tqms/api/tqms-vehicle-search.api';
import { billingKeys } from '@/lib/query/query-keys';

const DEBOUNCE_MS = 250;
const MIN_QUERY_LENGTH = 1;

export function useTqmsVehicleSearch(query: string, enabled = true) {
	const tenant = useOptionalTenantContext();
	const activeSanghBranch = tenant?.sanghBranch?.trim() ?? '';
	const normalizedQuery = query.trim();
	const [debouncedQuery, setDebouncedQuery] = useState('');

	useEffect(() => {
		const timeoutId = window.setTimeout(() => setDebouncedQuery(normalizedQuery), DEBOUNCE_MS);
		return () => window.clearTimeout(timeoutId);
	}, [normalizedQuery]);

	const canSearch = enabled && normalizedQuery.length >= MIN_QUERY_LENGTH;
	const isDebouncing = canSearch && normalizedQuery !== debouncedQuery;
	const searchQuery = useQuery({
		queryKey: billingKeys.tqmsVehicleSearch(debouncedQuery, activeSanghBranch),
		queryFn: ({ signal }) => searchTqmsVehicleMatches(
			debouncedQuery,
			signal,
			activeSanghBranch ? { sanghBranch: activeSanghBranch } : undefined,
		),
		enabled: debouncedQuery.length >= MIN_QUERY_LENGTH && canSearch && !isDebouncing,
		staleTime: 60_000,
		placeholderData: keepPreviousData,
	});
	const matches = canSearch ? (searchQuery.data ?? []) : [];

	return {
		matches,
		vehicles: matches.map((match) => match.tqmsVehicle),
		dataUpdatedAt: searchQuery.dataUpdatedAt,
		isLoading: isDebouncing || searchQuery.isFetching,
		error: searchQuery.error instanceof Error ? searchQuery.error.message : null,
	};
}
