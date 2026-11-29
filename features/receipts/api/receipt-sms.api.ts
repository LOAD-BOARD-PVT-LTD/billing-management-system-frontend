import { readVehicleResource } from '@/features/billing/api/vehicle-resource.api';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import { apiClient } from '@/lib/api/client';

export type PaidReceiptSmsInput = {
	billingType: 'MEMBERSHIP' | 'GENERAL';
	status: 'PAID' | 'CANCELLED' | 'PENDING';
	vehicleId: string;
	vehicleNumber: string;
};

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: null;
}

function getActiveSmsPhone(resource: Awaited<ReturnType<typeof readVehicleResource>>): string {
	const innerMetadata = asRecord(resource.innerContent.metadata);
	const resourceMetadata = asRecord(resource.resource.metadata);
	const externalMetadata = asRecord(resource.externalContent.metadata);
	const savedSmsPhone = innerMetadata?.smsPhone
		?? resourceMetadata?.smsPhone
		?? externalMetadata?.smsPhone
		?? resource.externalContent.smsPhone;
	if ((typeof savedSmsPhone === 'string' || typeof savedSmsPhone === 'number')
		&& String(savedSmsPhone).trim()) {
		return String(savedSmsPhone).trim();
	}

	for (const tags of [
		innerMetadata?.tags,
		resourceMetadata?.tags,
		externalMetadata?.tags,
		resource.innerContent.tags,
	]) {
		if (!Array.isArray(tags)) continue;
		const taggedPhone = tags
			.filter((tag): tag is string => typeof tag === 'string')
			.map((tag) => tag.trim())
			.find((tag) => tag.toLocaleLowerCase().startsWith('sms:'))
			?.slice(4)
			.trim();
		if (taggedPhone) return taggedPhone;
	}

	return resolveTqmsVehicleOwners(
		resource.innerContent.Owners ?? resource.innerContent.owners,
	).phone;
}

export async function sendPaidReceiptSms(receipt: PaidReceiptSmsInput): Promise<string> {
	if (receipt.status !== 'PAID') {
		throw new Error('भुक्तानी भएको रसिदमा मात्र सन्देश पठाउन मिल्छ।');
	}
	if (receipt.billingType !== 'MEMBERSHIP') {
		throw new Error('सवारी साधनको रसिदमा मात्र सन्देश पठाउन मिल्छ।');
	}

	const vehicleId = receipt.vehicleId.trim();
	const vehicleNumber = receipt.vehicleNumber.trim();
	if (!vehicleNumber) throw new Error('सवारी नम्बर उपलब्ध छैन।');

	const resource = await readVehicleResource(vehicleId, vehicleNumber);
	const to = getActiveSmsPhone(resource);
	if (!to) {
		throw new Error(`VehicleResource for ${vehicleId || vehicleNumber} has no active SMS phone number.`);
	}
	const response = asRecord(await apiClient.post<unknown>('sms/send', {
		templateId: 'PAID',
		to,
	}));
	if (response?.success !== true || response.queued !== true) {
		const message = typeof response?.message === 'string' && response.message.trim()
			? response.message.trim()
			: 'SMS सेवा सन्देश queue गर्न असफल भयो।';
		throw new Error(message);
	}

	return to;
}
