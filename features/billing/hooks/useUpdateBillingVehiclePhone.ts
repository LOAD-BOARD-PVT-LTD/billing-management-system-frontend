'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { updateVehicleSmsPhone } from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { VehiclePhoneUpdateInput } from '@/features/billing/schemas/vehicle-phone-update.schema';
import { billingKeys, vehicleResourceKeys } from '@/lib/query/query-keys';

export function useUpdateBillingVehiclePhone() {
	const queryClient = useQueryClient();
	const { isVehicleReconciliationV2Enabled } = useBootstrapContext();
	const mutation = useMutation({
		mutationFn: ({ vehicle, input }: { vehicle: BillingVehicle; input: VehiclePhoneUpdateInput }) =>
			updateVehicleSmsPhone(vehicle, input, { usePatchApi: isVehicleReconciliationV2Enabled }),
		onSuccess: () => {
			queryClient.removeQueries({ queryKey: [...billingKeys.all, 'tqms-vehicle-search'] });
			void queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all, refetchType: 'active' });
		},
	});

	return {
		updatePhone: (vehicle: BillingVehicle, input: VehiclePhoneUpdateInput) =>
			mutation.mutateAsync({ vehicle, input }),
		isSaving: mutation.isPending,
	};
}
