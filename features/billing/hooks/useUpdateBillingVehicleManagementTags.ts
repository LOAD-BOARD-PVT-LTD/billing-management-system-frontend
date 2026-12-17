'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import {
	updateVehicleManagementTags,
	type VehicleManagementTag,
} from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { billingKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

export function useUpdateBillingVehicleManagementTags() {
	const queryClient = useQueryClient();
	const { isVehicleReconciliationV2Enabled } = useBootstrapContext();
	const mutation = useMutation({
		mutationFn: ({ vehicle, tags }: { vehicle: BillingVehicle; tags: VehicleManagementTag[] }) =>
			updateVehicleManagementTags(vehicle, tags, { usePatchApi: isVehicleReconciliationV2Enabled }),
		onSuccess: () => {
			queryClient.removeQueries({ queryKey: [...billingKeys.all, 'tqms-vehicle-search'] });
			void queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all, refetchType: 'active' });
		},
	});

	return {
		updateManagementTags: (vehicle: BillingVehicle, tags: VehicleManagementTag[]) =>
			mutation.mutateAsync({ vehicle, tags }),
		isSaving: mutation.isPending,
	};
}
