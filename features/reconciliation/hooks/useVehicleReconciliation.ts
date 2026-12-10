import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { TqmsVehicleSearchMatch } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import type {
	ReconciliationFieldDiff,
	ReconciliationLookupResult,
	ReconciliationOption,
	OwnerChangeType,
} from '../types/reconciliation.types';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { reconcileVehicleLookup } from '../utils/reconciliation-helpers';
import { invalidateVehicleReconciliationCaches } from '../utils/reconciliation-cache';
import {
	executeReconciliationDecision,
	type ReconciliationAttemptCheckpoint,
} from '../utils/reconciliation-decision';

export type ReconcileLookupOptions = {
	signal?: AbortSignal;
	preloadedMatch?: TqmsVehicleSearchMatch;
	fallbackSmsPhone?: string;
	receipts?: ReceiptRecord[];
	loadFallbackReceipts?: (
		tqmsVehicle: BillingVehicle,
		billingVehicle: BillingVehicle,
	) => Promise<ReceiptRecord[]>;
};

export type ApplyDecisionOptions = {
	option: ReconciliationOption | null;
	ownerChangeType: OwnerChangeType | null;
	reason: string;
	performedBy: string;
	billingVehicle: BillingVehicle;
	tqmsVehicle: BillingVehicle;
	billingResource: VehicleResourceDocument;
	diffs: ReconciliationFieldDiff[];
};

export function useVehicleReconciliation() {
	const queryClient = useQueryClient();
	const [isReconciling, setIsReconciling] = useState(false);
	const [isApplying, setIsApplying] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const checkpointsRef = useRef<Map<string, ReconciliationAttemptCheckpoint>>(new Map());
	const isApplyingRef = useRef(false);

	const reconcileLookup = useCallback(
		async (
			vehicleNumber: string,
			options?: ReconcileLookupOptions,
		): Promise<ReconciliationLookupResult> => {
			setIsReconciling(true);
			setError(null);
			try {
				const result = await reconcileVehicleLookup(vehicleNumber, options);
				if (result.type === 'MATCHED' && result.cacheUpdated) {
					await invalidateVehicleReconciliationCaches(queryClient);
				}
				return result;
			} catch (err) {
				const msg = err instanceof Error ? err.message : 'सवारी खोज तथा प्रमाणीकरणमा समस्या आयो।';
				setError(msg);
				throw err;
			} finally {
				setIsReconciling(false);
			}
		},
		[queryClient],
	);

	const applyDecision = useCallback(
		async (options: ApplyDecisionOptions): Promise<BillingVehicle> => {
			if (isApplyingRef.current) {
				throw new Error('निर्णय सुरक्षित हुँदैछ, कृपया प्रतीक्षा गर्नुहोस्।');
			}
			isApplyingRef.current = true;
			setIsApplying(true);
			setError(null);

			try {
				return await executeReconciliationDecision(options, checkpointsRef.current);
			} catch (err) {
				const msg = err instanceof Error ? err.message : 'निर्णय सुरक्षित गर्न सकिएन।';
				setError(msg);
				throw err;
			} finally {
				isApplyingRef.current = false;
				setIsApplying(false);
			}
		},
		[],
	);

	return {
		reconcileLookup,
		applyDecision,
		isReconciling,
		isApplying,
		error,
	};
}
