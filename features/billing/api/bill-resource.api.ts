import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { formatBranchReceiptNumber } from '@/lib/receipts/receipt-number-display';
import { canonicalizeFiscalYearLabel } from '@/features/billing-rules/api/billingRuleResource';
import { dedupeFileReferences, toStoredFileReference, type StoredFileReference } from '@/shared/files';
import type {
	CreateBillInput,
	GeneralBillInput,
	BillResourceContent,
	BillResourcePayload,
	MembershipBillInput,
	SavedBill,
} from '@/features/billing/model/bill.types';

function resourceId(value: unknown): string | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const record = value as Record<string, unknown>;
	for (const key of ['id', 'resourceId', 'resource_id']) {
		const id = record[key];
		if (typeof id === 'string' || typeof id === 'number') {
			const normalized = String(id).trim();
			if (normalized) return normalized;
		}
	}
	for (const key of ['data', 'result', 'resource']) {
		const nestedId = resourceId(record[key]);
		if (nestedId) return nestedId;
	}
	return null;
}

function extractServerReceiptNumber(value: unknown): string {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
	const record = value as Record<string, unknown>;
	const inner = record.inner_content && typeof record.inner_content === 'object' && !Array.isArray(record.inner_content)
		? record.inner_content as Record<string, unknown>
		: null;
	const direct = inner?.receiptNumber ?? inner?.receipt_number ?? record.receiptNumber ?? record.receipt_number;
	if (typeof direct === 'string' && direct.trim()) return direct.trim();
	for (const key of ['data', 'result', 'resource']) {
		const nested = extractServerReceiptNumber(record[key]);
		if (nested) return nested;
	}
	return '';
}

function distinctOperatorName(ownerName: string, operatorName: string | undefined): string | null {
	const owner = ownerName.trim();
	const operator = operatorName?.trim() ?? '';
	if (!operator || operator.toLocaleLowerCase() === owner.toLocaleLowerCase()) return null;
	return operator;
}

export function buildBillResourceContent(input: MembershipBillInput): BillResourcePayload & {
	vehicle: BillResourceContent['vehicle'];
};
export function buildBillResourceContent(input: GeneralBillInput): BillResourcePayload;
export function buildBillResourceContent(input: CreateBillInput): BillResourcePayload;
export function buildBillResourceContent(input: CreateBillInput): BillResourcePayload {
	const {
		createdBy,
		details,
		items,
		subtotal,
		discount,
		vatAmount = 0,
		vatRatePct = 0,
		vatBillingEntityIds = [],
		paymentMethod,
		note,
	} = input;
	const operatorName = input.billingType === 'GENERAL'
		? null
		: distinctOperatorName(input.vehicle.ownerName, input.vehicle.operatorName);
	const vehicleResourceId = input.billingType === 'GENERAL'
		? ''
		: input.vehicle.vehicleResourceId?.trim() || input.vehicle.cacheId?.trim() || '';
	const cacheId = input.billingType === 'GENERAL'
		? ''
		: input.vehicle.cacheId?.trim() || vehicleResourceId || '';
	const attachments = input.attachments ? dedupeFileReferences(input.attachments) : [];
	return {
		billingType: input.billingType ?? 'MEMBERSHIP',
		...(vehicleResourceId ? { vehicleResourceId } : {}),
		...(cacheId ? { cacheId } : {}),
		...(createdBy ? { createdBy } : {}),
		...(input.billingType === 'GENERAL'
			? { customer: input.customer }
			: {
				vehicle: {
					id: input.vehicle.tqmsVehicleId,
					...(vehicleResourceId ? { vehicleResourceId } : {}),
					...(cacheId ? { cacheId } : {}),
					vehicleNumber: input.vehicle.vehicleNumber,
					vehicleType: input.vehicle.vehicleType,
					ownerName: input.vehicle.ownerName,
					...(operatorName ? { operatorName } : {}),
					...(input.vehicle.route?.trim() ? { route: input.vehicle.route.trim() } : {}),
					phone: input.vehicle.phone,
					smsPhone: input.vehicle.smsPhone || input.vehicle.phone,
					address: input.vehicle.ownerAddress,
				},
			}),
		branch: {
			id: details.branchId,
			name: details.branchName,
			BranchCode: details.branchCode,
			address: details.branchAddress,
			phone: details.branchPhone,
			contactPerson: details.branchContactPerson,
		},
		fiscalYear: canonicalizeFiscalYearLabel(details.fiscalYear || details.fiscalYearName)
			?? (details.fiscalYear || details.fiscalYearName),
		billingDate: details.billingDate,
		paidAt: new Date().toISOString(),
		periodStart: details.periodStart,
		periodEnd: details.periodEnd,
		billingMonths: details.billingMonths,
		items: items.map((item) => ({
			feeHeadId: item.feeHeadId ?? '',
			title: item.title.trim(),
			billingEntityId: item.entityId ?? '',
			billingEntity: item.entity.trim(),
			ruleId: item.ruleId ?? null,
			amount: item.amount,
			...(item.billingMonths && item.billingMonths > 0 ? { billingMonths: item.billingMonths } : {}),
			...(item.frequency ? { frequency: item.frequency } : {}),
			...(item.period !== undefined ? { period: item.period } : {}),
			...(item.validity ? { validity: item.validity } : {}),
			...(item.validUntil?.trim() ? { validUntil: item.validUntil.trim() } : {}),
			...(item.note?.trim() ? { note: item.note.trim() } : {}),
		})),
		subtotal,
		discount,
		...(vatAmount > 0 || vatRatePct > 0 ? {
			vatAmount,
			vatRatePct,
			vatBillingEntityIds,
		} : {}),
		total: Math.max(0, subtotal - discount + vatAmount),
		paymentMethod,
		note: note.trim(),
		...(attachments.length > 0 ? { attachments } : {}),
	};
}

export async function createBill(input: CreateBillInput): Promise<SavedBill> {
	const resourceContent = buildBillResourceContent(input);
	const content: BillResourceContent = {
		...resourceContent,
		vehicle: resourceContent.vehicle ?? {
			id: '',
			vehicleNumber: '',
			vehicleType: '',
			ownerName: resourceContent.customer?.name ?? '',
			phone: resourceContent.customer?.phone ?? '',
			address: resourceContent.customer?.address ?? '',
		},
		fiscalYearName: input.details.fiscalYearName,
	};
	const response = await apiClient.post<unknown>(endpoints.resources.bill.create(), {
		resource_name: 'BillResource',
		inner_content: resourceContent,
		external_content: null,
	});
	const id = resourceId(response);
	if (!id) throw new Error('The created BillResource did not return a resource ID.');

	const serverReceiptNumber = extractServerReceiptNumber(response);
	return {
		id,
		receiptNumber: serverReceiptNumber || formatBranchReceiptNumber(content.branch.BranchCode, id),
		createdAt: new Date().toISOString(),
		content,
	};
}

function resourceIdValue(id: string): string | number {
	return /^\d+$/u.test(id) ? Number(id) : id;
}

export async function attachReceiptPdfToBill(
	bill: SavedBill,
	receiptPdf: StoredFileReference,
): Promise<SavedBill> {
	const billId = bill.id.trim();
	if (!billId) {
		throw new Error('Bill ID is required to associate a receipt PDF.');
	}

	const normalizedPdf = toStoredFileReference(receiptPdf);
	const {
		fiscalYearName: _fiscalYearName,
		vehicle: rawVehicle,
		...restContent
	} = bill.content;
	void _fiscalYearName;

	const isGeneralBill = restContent.billingType === 'GENERAL' && Boolean(restContent.customer);
	const {
		fiscalYear: rawFiscalYear,
		...contentFields
	} = restContent;
	const innerContent: BillResourcePayload & { receiptNumber?: string } = {
		...contentFields,
		...(bill.receiptNumber ? { receiptNumber: bill.receiptNumber } : {}),
		fiscalYear: canonicalizeFiscalYearLabel(rawFiscalYear || bill.content.fiscalYearName)
			?? (rawFiscalYear || bill.content.fiscalYearName),
		...(isGeneralBill ? {} : { vehicle: rawVehicle }),
		receiptPdf: normalizedPdf,
	};

	await apiClient.put<void>(endpoints.resources.bill.update(billId), {
		id: resourceIdValue(billId),
		resource_name: 'BillResource',
		inner_content: innerContent,
		external_content: null,
	});

	return {
		...bill,
		content: {
			...bill.content,
			receiptPdf: normalizedPdf,
		},
	};
}
