import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import type { BillingVehicle } from '@/features/billing/model/types';
import { isReconciliationV2UnsupportedError } from '@/features/reconciliation/api/reconciliation-v2.api';
import {
	linkPhysicalVehicleIdentity,
	type LinkPhysicalVehicleResult,
} from '../utils/link-physical-vehicle';

export interface LinkVehicleIdentityV2Input {
	existingVehicleResourceId?: string;
	existingResource?: VehicleResourceDocument | null;
	expectedVersion?: number | null;
	tqmsVehicle: BillingVehicle;
	performedBy: string;
	reason?: string;
}

export interface MarkVehicleDistinctV2Input {
	sourceVehicleResourceId: string;
	tqmsVehicleId: string;
	vehicleNumber: string;
	reason?: string;
}

function nextIdempotencyKey(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}
	return `idlink-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function linkVehicleIdentityV2(
	input: LinkVehicleIdentityV2Input & { useV2?: boolean },
): Promise<LinkPhysicalVehicleResult> {
	const existingVehicleResourceId = (
		input.existingVehicleResourceId
		?? input.existingResource?.id
		?? ''
	).trim();

	if (input.useV2 && existingVehicleResourceId) {
		try {
			const payload = await apiClient.post<Record<string, unknown>>(
				endpoints.vehicles.identityLink,
				{
					existingVehicleResourceId: String(existingVehicleResourceId),
					...(input.expectedVersion !== undefined && input.expectedVersion !== null
						? { expectedVersion: input.expectedVersion }
						: {}),
					tqmsVehicleId: String(input.tqmsVehicle.tqmsVehicleId || '').trim(),
					vehicleNumber: input.tqmsVehicle.vehicleNumber.trim(),
					reason: input.reason?.trim() || 'उही भौतिक सवारी लिंक गरियो',
					tqmsSnapshot: input.tqmsVehicle.resourceContent ?? {},
				},
				{
					headers: {
						'Idempotency-Key': nextIdempotencyKey(),
					},
				},
			);
			const data = (payload.data && typeof payload.data === 'object' ? payload.data : payload) as Record<string, unknown>;
			return {
				resourceId: String(data.vehicleResourceId ?? existingVehicleResourceId),
				previousVehicleId: String(data.previousVehicleId ?? ''),
				newVehicleId: String(data.newVehicleId ?? input.tqmsVehicle.tqmsVehicleId ?? ''),
				previousVehicleNumber: String(data.previousVehicleNumber ?? ''),
				newVehicleNumber: String(data.newVehicleNumber ?? input.tqmsVehicle.vehicleNumber ?? ''),
				changeType: String(data.changeType ?? 'IDENTITY_CHANGE') as LinkPhysicalVehicleResult['changeType'],
				isBlacklisted: Boolean(data.isBlacklisted),
			};
		} catch (error) {
			if (!isReconciliationV2UnsupportedError(error)) {
				throw error;
			}
		}
	}

	if (!input.existingResource) {
		throw new Error('भौतिक सवारी लिंक गर्न VehicleResource विवरण उपलब्ध छैन।');
	}
	return linkPhysicalVehicleIdentity({
		tqmsVehicle: input.tqmsVehicle,
		existingResource: input.existingResource,
		performedBy: input.performedBy,
		reason: input.reason,
	});
}

export async function markVehicleDistinctV2(
	input: MarkVehicleDistinctV2Input & { useV2?: boolean },
): Promise<void> {
	if (!input.useV2 || !input.sourceVehicleResourceId.trim()) return;
	try {
		await apiClient.post(endpoints.vehicles.identityMarkDistinct, {
			sourceVehicleResourceId: String(input.sourceVehicleResourceId).trim(),
			tqmsVehicleId: String(input.tqmsVehicleId || '').trim(),
			vehicleNumber: input.vehicleNumber.trim(),
			...(input.reason ? { reason: input.reason } : {}),
		});
	} catch (error) {
		if (!isReconciliationV2UnsupportedError(error)) {
			throw error;
		}
	}
}
