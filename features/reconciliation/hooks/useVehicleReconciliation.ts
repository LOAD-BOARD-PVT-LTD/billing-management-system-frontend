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
import {
	commitVehicleReconciliation,
	evaluateVehicleReconciliation,
	isReconciliationV2UnsupportedError,
} from '../api/reconciliation-v2.api';
import {
	buildVehicleResourceDocumentFromEvaluation,
	ReconciliationConflictError,
	type EvaluateReconciliationResponse,
} from '../schemas/reconciliation-v2.schema';
import {
	areEquivalentReconciliationAddresses,
	isOwnerReconciliationDiff,
	reconcileVehicleLookup,
} from '../utils/reconciliation-helpers';
import { invalidateVehicleReconciliationCaches } from '../utils/reconciliation-cache';
import {
	buildReconciliationAttemptKey,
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
	useV2?: boolean;
	tqmsSnapshotFetchedAt?: string;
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
	useV2?: boolean;
	expectedVersion?: number | null;
	tqmsFingerprint?: string | null;
};

function generateIdempotencyKey(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `rec-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function mapEvaluateResponseToLookupResult(
	evaluation: EvaluateReconciliationResponse,
	fallbackTqmsVehicle?: BillingVehicle | null,
): ReconciliationLookupResult {
	const tqmsVehicle = evaluation.tqmsVehicle ?? fallbackTqmsVehicle;
	if (!tqmsVehicle) {
		throw new Error('TQMS सवारी विवरण उपलब्ध छैन।');
	}

	const v2Meta = {
		status: evaluation.status,
		vehicleUid: evaluation.vehicleUid,
		version: evaluation.version,
		tqmsFingerprint: evaluation.tqmsFingerprint,
		canConfirmNumberChange: evaluation.permissions.canConfirmNumberChange,
		canReconcile: evaluation.permissions.canReconcile,
		permissions: evaluation.permissions,
		blacklist: evaluation.blacklist,
		similarCandidates: evaluation.similarCandidates,
		routePermit: evaluation.routePermit,
	};

	if (evaluation.status === 'NEW_VEHICLE' && !evaluation.vehicleResourceId) {
		return {
			type: 'RESOURCE_MISSING',
			tqmsVehicle: {
				...tqmsVehicle,
				...(evaluation.vehicleUid ? { vehicleUid: evaluation.vehicleUid } : {}),
				...(evaluation.version !== null ? { vehicleResourceVersion: evaluation.version } : {}),
			},
			hasBillingHistory: evaluation.hasBillingHistory,
			v2: v2Meta,
		};
	}

	const baseBillingVehicle = evaluation.billingVehicle ?? tqmsVehicle;
	const resolvedBillingVehicle: BillingVehicle = evaluation.status === 'NEW_VEHICLE'
		? {
			...tqmsVehicle,
			id: evaluation.vehicleResourceId || baseBillingVehicle.id,
			vehicleResourceId: evaluation.vehicleResourceId || baseBillingVehicle.vehicleResourceId,
			cacheId: baseBillingVehicle.cacheId || evaluation.vehicleResourceId || undefined,
			...(evaluation.vehicleUid ? { vehicleUid: evaluation.vehicleUid } : {}),
			...(evaluation.version !== null ? { vehicleResourceVersion: evaluation.version } : {}),
			smsPhone: baseBillingVehicle.smsPhone || tqmsVehicle.smsPhone,
			...(baseBillingVehicle.managementTags ? { managementTags: baseBillingVehicle.managementTags } : {}),
		}
		: {
			...baseBillingVehicle,
			...(evaluation.vehicleResourceId && !baseBillingVehicle.vehicleResourceId
				? { vehicleResourceId: evaluation.vehicleResourceId }
				: {}),
			...(evaluation.vehicleUid ? { vehicleUid: evaluation.vehicleUid } : {}),
			...(evaluation.version !== null ? { vehicleResourceVersion: evaluation.version } : {}),
		};

	const billingResource = buildVehicleResourceDocumentFromEvaluation(evaluation, resolvedBillingVehicle);
	const sanitizedDiffs = evaluation.diffs.filter((diff) => {
		if (diff.key === 'branch') return false;
		if (
			diff.key === 'ownerAddress'
			&& areEquivalentReconciliationAddresses(diff.billingValue, diff.tqmsValue)
		) {
			return false;
		}
		return true;
	});
	const hasRealChanges = sanitizedDiffs.some((diff) => diff.isChanged);

	if (evaluation.status === 'RECONCILIATION_REQUIRED' && hasRealChanges) {
		return {
			type: 'RECONCILIATION_REQUIRED',
			billingVehicle: resolvedBillingVehicle,
			tqmsVehicle,
			billingResource,
			diffs: sanitizedDiffs,
			v2: v2Meta,
		};
	}

	return {
		type: 'MATCHED',
		billingVehicle: resolvedBillingVehicle,
		tqmsVehicle,
		billingResource,
		diffs: sanitizedDiffs,
		v2: v2Meta,
	};
}

export function resolveV2CommitDecision(options: Pick<ApplyDecisionOptions, 'option' | 'ownerChangeType' | 'diffs'>): {
	decision: 'KEEP_BILLING' | 'UPDATE_TQMS';
	ownerChangeType: OwnerChangeType | null;
} {
	const decision: 'KEEP_BILLING' | 'UPDATE_TQMS' = (
		options.option === 'UPDATE_TQMS'
		|| (options.option === null && Boolean(options.ownerChangeType))
	)
		? 'UPDATE_TQMS'
		: 'KEEP_BILLING';
	const hasContactOrOwnerChange = Boolean(
		!options.ownerChangeType
		&& decision === 'UPDATE_TQMS'
		&& options.diffs.some((diff) => isOwnerReconciliationDiff(diff) && diff.isChanged),
	);
	return {
		decision,
		ownerChangeType: options.ownerChangeType ?? (hasContactOrOwnerChange ? 'NAME_CORRECTION' : null),
	};
}

export function useVehicleReconciliation() {
	const queryClient = useQueryClient();
	const [isReconciling, setIsReconciling] = useState(false);
	const [isApplying, setIsApplying] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const checkpointsRef = useRef<Map<string, ReconciliationAttemptCheckpoint>>(new Map());
	const idempotencyKeysRef = useRef<Map<string, string>>(new Map());
	const isApplyingRef = useRef(false);

	const reconcileLookup = useCallback(
		async (
			vehicleNumber: string,
			options?: ReconcileLookupOptions,
		): Promise<ReconciliationLookupResult> => {
			setIsReconciling(true);
			setError(null);
			try {
				if (options?.useV2) {
					try {
						const evaluation = await evaluateVehicleReconciliation(
							{
								vehicleNumber,
								tqmsVehicleId: options.preloadedMatch?.tqmsVehicle.tqmsVehicleId,
								tqmsSnapshot: options.preloadedMatch?.tqmsVehicle.resourceContent,
								tqmsSnapshotFetchedAt: options.tqmsSnapshotFetchedAt,
								fallbackTqmsVehicle: options.preloadedMatch?.tqmsVehicle,
								fallbackSmsPhone: options.fallbackSmsPhone,
								includeReceipts: true,
								includeSimilarCandidates: true,
								includeRouteDetails: false,
							},
							options.signal,
						);
						return mapEvaluateResponseToLookupResult(evaluation, options.preloadedMatch?.tqmsVehicle);
					} catch (v2Error) {
						if (!isReconciliationV2UnsupportedError(v2Error)) {
							throw v2Error;
						}
					}
				}

				const result = await reconcileVehicleLookup(vehicleNumber, options);
				if (result.type === 'MATCHED' && result.cacheUpdated) {
					void invalidateVehicleReconciliationCaches(queryClient);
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
				const canCommitV2 = Boolean(
					options.useV2
					&& options.billingResource.id.trim()
					&& options.expectedVersion !== undefined
					&& options.expectedVersion !== null
					&& options.tqmsFingerprint?.trim(),
				);
				if (canCommitV2) {
					const attemptKey = buildReconciliationAttemptKey({
						option: options.option,
						ownerChangeType: options.ownerChangeType,
						reason: options.reason,
						performedBy: options.performedBy,
						billingVehicle: options.billingVehicle,
						tqmsVehicle: options.tqmsVehicle,
						billingResource: options.billingResource,
						diffs: options.diffs,
					});
					const existingKey = idempotencyKeysRef.current.get(attemptKey);
					const idempotencyKey = existingKey ?? generateIdempotencyKey();
					idempotencyKeysRef.current.set(attemptKey, idempotencyKey);

					const { decision, ownerChangeType } = resolveV2CommitDecision(options);
					try {
						const committed = await commitVehicleReconciliation({
							vehicleResourceId: options.billingResource.id,
							expectedVersion: options.expectedVersion as number,
							tqmsFingerprint: options.tqmsFingerprint as string,
							decision,
							ownerChangeType,
							reason: options.reason,
							tqmsSnapshot: options.tqmsVehicle.resourceContent ?? {},
							idempotencyKey,
							fallbackVehicle: decision === 'UPDATE_TQMS' ? options.tqmsVehicle : options.billingVehicle,
						});
						idempotencyKeysRef.current.delete(attemptKey);
						const resolvedVehicle = committed.billingVehicle
							?? (decision === 'UPDATE_TQMS' ? options.tqmsVehicle : options.billingVehicle);
						const tqmsVehicleTypeId = (
							resolvedVehicle.tqmsVehicleTypeId?.trim()
							|| options.tqmsVehicle.tqmsVehicleTypeId?.trim()
							|| options.billingVehicle.tqmsVehicleTypeId?.trim()
							|| ''
						);
						const vehicleCategoryId = (
							resolvedVehicle.vehicleCategoryId?.trim()
							|| options.tqmsVehicle.vehicleCategoryId?.trim()
							|| options.billingVehicle.vehicleCategoryId?.trim()
							|| undefined
						);
						const vehicleCategoryName = (
							resolvedVehicle.vehicleCategoryName?.trim()
							|| options.tqmsVehicle.vehicleCategoryName?.trim()
							|| options.billingVehicle.vehicleCategoryName?.trim()
							|| undefined
						);
						return {
							...resolvedVehicle,
							tqmsVehicleTypeId,
							...(vehicleCategoryId ? { vehicleCategoryId } : {}),
							...(vehicleCategoryName ? { vehicleCategoryName } : {}),
							vehicleResourceId: committed.vehicleResourceId || options.billingResource.id,
							cacheId: options.billingVehicle.cacheId || committed.vehicleResourceId || options.billingResource.id,
							...(committed.vehicleUid ? { vehicleUid: committed.vehicleUid } : {}),
							...(committed.version !== null ? { vehicleResourceVersion: committed.version } : {}),
							smsPhone: resolvedVehicle.smsPhone || options.billingVehicle.smsPhone || options.tqmsVehicle.smsPhone,
						};
					} catch (v2Error) {
						if (v2Error instanceof ReconciliationConflictError) {
							idempotencyKeysRef.current.delete(attemptKey);
							throw v2Error;
						}
						if (!isReconciliationV2UnsupportedError(v2Error)) {
							throw v2Error;
						}
					}
				}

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
