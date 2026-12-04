import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
	fetchTqmsVehicleTypes,
	syncTqmsVehicleTypes,
} from '@/features/vehicle/mappings/tqms-vehicle-type/api/tqms-vehicle-type.api';
import type { TqmsVehicleTypeOption } from '@/features/vehicle/mappings/tqms-vehicle-type/types/tqms-vehicle-type.types';
import { tqmsVehicleTypeKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

export function useTqmsVehicleTypes(enabled: boolean) {
	const queryClient = useQueryClient();
	const query = useQuery({
		queryKey: tqmsVehicleTypeKeys.lists(),
		queryFn: fetchTqmsVehicleTypes,
		enabled,
		staleTime: 60 * 60 * 1000,
		gcTime: 60 * 60 * 1000,
	});
	const syncMutation = useMutation({
		mutationFn: syncTqmsVehicleTypes,
		onSuccess: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: tqmsVehicleTypeKeys.lists() }),
				queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
			]);
		},
	});
	const reload = () => query.refetch();
	const sync = syncMutation.mutateAsync;
	const error = query.error instanceof Error
		? query.error.message
		: syncMutation.error instanceof Error
			? syncMutation.error.message
			: null;

	return {
		data: query.data ?? [] as TqmsVehicleTypeOption[],
		isLoading: query.isLoading,
		isRefreshing: query.isFetching && !query.isLoading,
		isSyncing: syncMutation.isPending,
		syncResult: syncMutation.data,
		syncError: syncMutation.error instanceof Error ? syncMutation.error.message : null,
		loadError: query.error instanceof Error ? query.error.message : null,
		error,
		reload,
		sync,
	};
}
