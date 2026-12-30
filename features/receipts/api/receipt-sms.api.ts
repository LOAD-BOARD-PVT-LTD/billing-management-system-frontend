import { readVehicleResource } from '@/features/billing/api/vehicle-resource.api';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import {
  parseSmsSendResponse,
  type SmsTemplatePayload,
  type SmsTemplateV1,
} from '@/features/notifications/api/sms-v1.api';
import { toCanonicalBsDate } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { getApiRequestContext } from '@/lib/api/request-context';
import { INVALID_PHONE_NUMBER_ERROR, isValidPhoneNumber, normalizePhoneInput } from '@/lib/validation/phone';
import { toEnglishDigits } from '@/utils/numbers';

export type PaidReceiptSmsInput = {
	billingType: 'MEMBERSHIP' | 'GENERAL';
	status: 'PAID' | 'CANCELLED' | 'PENDING';
	vehicleId: string;
	vehicleNumber: string;
	amount: number;
	expiryBs?: string;
	sanghBranch?: string;
	templateId?: string;
	smsType?: string;
	fallbackPhone?: string;
};

export interface PaidReceiptSmsResult {
	receiver: string;
	contacts: string;
	shootId: string;
	message: string;
	rawResponse: string;
	templateId: string;
	sanghBranch: string;
	amount: number;
	expiryBs: string;
}

export function resolvePaidSmsTemplateId(templates?: readonly SmsTemplateV1[]): string {
	if (!templates || templates.length === 0) return 'PAID';
	const isPaidMatch = (template: SmsTemplateV1) => (
		template.smsType.trim().toUpperCase() === 'PAID'
		|| template.id.trim().toUpperCase() === 'PAID'
	);
	const activePaid = templates.find((template) => template.active !== false && isPaidMatch(template));
	if (activePaid?.id.trim()) return activePaid.id.trim();
	const anyPaid = templates.find(isPaidMatch);
	if (anyPaid?.id.trim()) return anyPaid.id.trim();
	return 'PAID';
}

export function normalizeReceiptExpiryBs(value?: string): string {
	const raw = (value ?? '').trim();
	if (!raw) return '';
	const canonical = toCanonicalBsDate(raw);
	if (canonical) return canonical;
	return toEnglishDigits(raw).replaceAll('/', '-');
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: null;
}

function text(value: unknown): string {
	return typeof value === 'string' && value.trim() ? value.trim() : '';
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

function resolveTenantSanghBranch(
	explicitSanghBranch: string | undefined,
	resource: Awaited<ReturnType<typeof readVehicleResource>>,
): string {
	return (
		text(explicitSanghBranch)
		|| text(getApiRequestContext().tenantId)
		|| text(resource.resource.sanghBranch)
		|| text(resource.innerContent.sanghBranch)
		|| resolveTqmsVehicleOwners(resource.innerContent.Owners ?? resource.innerContent.owners).branch
	);
}

export async function sendPaidReceiptSms(receipt: PaidReceiptSmsInput): Promise<PaidReceiptSmsResult> {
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
	const rawReceiver = getActiveSmsPhone(resource) || text(receipt.fallbackPhone);
	if (!rawReceiver) {
		throw new Error(`VehicleResource for ${vehicleId || vehicleNumber} has no active SMS phone number.`);
	}
	const receiver = normalizePhoneInput(rawReceiver);
	if (!isValidPhoneNumber(receiver)) {
		throw new Error(INVALID_PHONE_NUMBER_ERROR);
	}

	const smsType = text(receipt.smsType) || 'PAID';
	const templateId = text(receipt.templateId) || 'PAID';
	const sanghBranch = resolveTenantSanghBranch(receipt.sanghBranch, resource);
	const amount = Number.isFinite(receipt.amount) ? receipt.amount : 0;
	const expiryBs = normalizeReceiptExpiryBs(receipt.expiryBs);

	const payload: SmsTemplatePayload = {
		receiver,
		smsType,
		templateId,
		vehicleNumber,
		sanghBranch,
		amount,
		expiryBs,
	};

	const raw = await apiClient.post<unknown>(endpoints.sms.send, payload);
	const parsed = parseSmsSendResponse(raw, receiver);

	return {
		receiver,
		contacts: parsed.contacts || receiver,
		shootId: parsed.shootId,
		message: parsed.message,
		rawResponse: parsed.rawResponse,
		templateId,
		sanghBranch,
		amount,
		expiryBs,
	};
}
