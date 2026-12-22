import type { BillingLine, BillingVehicle } from '@/features/billing/model/types';
import type { StoredFileReference } from '@/shared/files';

export type BillDetails = {
	branchId: string;
	branchName: string;
	branchCode: string;
	branchAddress: string;
	branchPhone: string;
	branchContactPerson: string;
	allowManualReceiptAmountOverride: boolean;
	fiscalYear: string;
	fiscalYearName: string;
	billingDate: string;
	periodStart: string;
	periodEnd: string;
	billingMonths: number;
};

export type BillCustomer = {
	name: string;
	phone: string;
	address: string;
	panNumber: string;
};

export type BillingType = 'MEMBERSHIP' | 'GENERAL';

export type BillResourceContent = {
	billingType?: BillingType;
	vehicleResourceId?: string;
	cacheId?: string;
	createdBy?: {
		id: string;
		name: string;
		username: string;
	};
	vehicle: {
		id: string;
		vehicleResourceId?: string;
		cacheId?: string;
		vehicleNumber: string;
		vehicleType: string;
		ownerName: string;
		operatorName?: string;
		route?: string;
		phone: string;
		smsPhone?: string;
		address: string;
	};
	customer?: BillCustomer;
	branch: {
		id: string;
		name: string;
		BranchCode: string;
		address: string;
		phone: string;
		contactPerson: string;
	};
	fiscalYear: string;
	fiscalYearName: string;
	billingDate: string;
	paidAt?: string;
	periodStart: string;
	periodEnd: string;
	billingMonths: number;
	items: Array<{
		feeHeadId: string;
		title: string;
		billingEntityId: string;
		billingEntity: string;
		ruleId: string | null;
		amount: number;
		billingMonths?: number;
		frequency?: 'ONE_TIME' | 'PERIODIC';
		period?: 'FISCAL_YEAR' | 'MONTH' | null;
		periodId?: string;
		billingPeriodType?: string;
		fiscalYear?: string;
		remarks?: string;
		validity?: 'SAME_DAY' | 'END_OF_MONTH' | 'END_OF_FISCAL_YEAR';
		validUntil?: string;
		note?: string;
	}>;
	subtotal: number;
	discount: number;
	vatAmount?: number;
	vatRatePct?: number;
	vatBillingEntityIds?: string[];
	total: number;
	paymentMethod: string;
	note: string;
	attachments?: StoredFileReference[];
	receiptPdf?: StoredFileReference;
};

export type BillResourcePayload = Omit<BillResourceContent, 'fiscalYearName' | 'vehicle'> & {
	vehicle?: BillResourceContent['vehicle'];
};

type CreateBillBase = {
	createdBy?: NonNullable<BillResourceContent['createdBy']>;
	details: BillDetails;
	items: BillingLine[];
	subtotal: number;
	discount: number;
	vatAmount?: number;
	vatRatePct?: number;
	vatBillingEntityIds?: string[];
	paymentMethod: string;
	note: string;
	attachments?: StoredFileReference[];
};

export type MembershipBillInput = CreateBillBase & {
	billingType?: 'MEMBERSHIP';
	vehicle: BillingVehicle;
	customer?: never;
};

export type GeneralBillInput = CreateBillBase & {
	billingType: 'GENERAL';
	vehicle?: never;
	customer: BillCustomer;
};

export type CreateBillInput = MembershipBillInput | GeneralBillInput;

export type SavedBill = {
	id: string;
	receiptNumber: string;
	createdAt: string;
	content: BillResourceContent;
};
