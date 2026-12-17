import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import type { BillingVehicle } from '@/features/billing/model/types';
import {
	parseCommitReconciliationResponse,
	parseEvaluateReconciliationResponse,
	ReconciliationConflictError,
	unwrapV2ResponsePayload,
	type CommitReconciliationRequest,
	type CommitReconciliationResponse,
	type EvaluateReconciliationRequest,
	type EvaluateReconciliationResponse,
} from '../schemas/reconciliation-v2.schema';

export function isReconciliationV2UnsupportedError(error: unknown): boolean {
	if (isApiError(error)) {
		if (error.status === 405 || error.status === 501) return true;
		if (error.status === 404) {
			const detail = `${error.code ?? ''} ${error.detail ?? ''} ${error.message}`.toLowerCase();
			return !detail.includes('vehicle_not_found') && !detail.includes('vehicleresource');
		}
		return false;
	}
	return error instanceof Error
		&& /Request failed \((?:405|501)\)/iu.test(error.message);
}

export async function evaluateVehicleReconciliation(
	input: EvaluateReconciliationRequest & {
		fallbackTqmsVehicle?: BillingVehicle | null;
		fallbackSmsPhone?: string;
	},
	signal?: AbortSignal,
): Promise<EvaluateReconciliationResponse> {
	const tqmsVehicleId = input.tqmsVehicleId !== undefined && input.tqmsVehicleId !== null
		? String(input.tqmsVehicleId).trim()
		: '';
	const body: Record<string, unknown> = {
		vehicleNumber: input.vehicleNumber.trim(),
		...(tqmsVehicleId ? { tqmsVehicleId } : {}),
		...(input.tqmsSnapshot ? { tqmsSnapshot: input.tqmsSnapshot } : {}),
		...(input.tqmsSnapshotFetchedAt ? { tqmsSnapshotFetchedAt: input.tqmsSnapshotFetchedAt } : {}),
		includeReceipts: input.includeReceipts ?? true,
		receiptsLimit: input.receiptsLimit ?? 50,
		includeSimilarCandidates: input.includeSimilarCandidates ?? true,
		includeRouteDetails: input.includeRouteDetails ?? false,
	};

	const payload = await apiClient.post<unknown>(
		endpoints.vehicles.reconcileEvaluate,
		body,
		{ signal },
	);
	return parseEvaluateReconciliationResponse(
		payload,
		input.fallbackTqmsVehicle,
		input.fallbackSmsPhone,
	);
}

export async function commitVehicleReconciliation(
	input: CommitReconciliationRequest & {
		idempotencyKey: string;
		fallbackVehicle?: BillingVehicle | null;
	},
): Promise<CommitReconciliationResponse> {
	const body = {
		vehicleResourceId: String(input.vehicleResourceId).trim(),
		expectedVersion: input.expectedVersion,
		tqmsFingerprint: input.tqmsFingerprint,
		decision: input.decision,
		ownerChangeType: input.ownerChangeType,
		reason: input.reason.trim(),
		tqmsSnapshot: input.tqmsSnapshot,
	};

	try {
		const payload = await apiClient.post<unknown>(
			endpoints.vehicles.reconcileCommit,
			body,
			{
				headers: {
					'Idempotency-Key': input.idempotencyKey,
				},
			},
		);
		return parseCommitReconciliationResponse(payload, input.fallbackVehicle);
	} catch (error) {
		if (isApiError(error) && error.status === 409) {
			let currentVersion: number | null = null;
			let latestEvaluation: EvaluateReconciliationResponse | null = null;
			try {
				const rawConflictBody = error.payload
					?? (error.detail ? JSON.parse(error.detail) : null);
				if (rawConflictBody && typeof rawConflictBody === 'object') {
					const root = unwrapV2ResponsePayload(rawConflictBody);
					if (typeof root.currentVersion === 'number' && Number.isFinite(root.currentVersion)) {
						currentVersion = root.currentVersion;
					}
					if (root.latestEvaluation && typeof root.latestEvaluation === 'object') {
						latestEvaluation = parseEvaluateReconciliationResponse(
							root.latestEvaluation,
							input.fallbackVehicle,
						);
					}
				}
			} catch {
				// Keep default conflict error message when detail is plain text.
			}
			throw new ReconciliationConflictError(
				'अर्को प्रयोगकर्ताले यो सवारी विवरण अद्यावधिक गर्नुभएको छ। नवीनतम फरक जाँच गरी पुनः पुष्टि गर्नुहोस्।',
				{ currentVersion, latestEvaluation },
			);
		}
		throw error;
	}
}
