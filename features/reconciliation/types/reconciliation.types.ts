import type { BillingVehicle } from '@/features/billing/model/types';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { SimilarPhysicalVehicleCandidate } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';

export type ReconciliationV2LookupMetadata = {
	status: 'MATCHED' | 'NEW_VEHICLE' | 'RECONCILIATION_REQUIRED' | 'IDENTITY_LINK_REQUIRED' | 'BLACKLISTED';
	vehicleUid?: string | null;
	version?: number | null;
	tqmsFingerprint?: string | null;
	canConfirmNumberChange?: boolean;
	canReconcile?: boolean;
	permissions?: {
		canConfirmNumberChange?: boolean;
		canReconcile?: boolean;
		canChangeOwner?: boolean;
		missingPermissions?: string[];
	};
	blacklist?: {
		isBlacklisted: boolean;
		reason: string | null;
		matchedVia: string | null;
	};
	similarCandidates?: SimilarPhysicalVehicleCandidate[];
	routePermit?: {
		route: string;
		expiryBs?: string | null;
		expiryAd?: string | null;
		cached?: boolean;
	} | null;
};

export type ReconciliationOption = 'KEEP_BILLING' | 'UPDATE_TQMS' | 'CREATE_NEW_MEMBER';
export type OwnerChangeType = 'NAME_CORRECTION' | 'OWNERSHIP_TRANSFER';
export type ReconciliationDecision = {
	option: ReconciliationOption | null;
	ownerChangeType: OwnerChangeType | null;
	reason: string;
};

export type ReconciliationFieldDiff = {
	key: string;
	label: string;
	billingValue: string;
	tqmsValue: string;
	isChanged: boolean;
};

export type ReconciliationAuditEntry = {
	action: ReconciliationOption;
	timestamp: string;
	performedBy: string;
	reason: string;
	changedFields: Array<{
		field: string;
		label: string;
		oldValue: string;
		newValue: string;
	}>;
};

export type VehicleOwnershipHistoryEntry = {
	previousOwners: unknown;
	transferredAt: string;
	performedBy: string;
	reason: string;
	transferType: string;
};

export type ResolvedVehicleOwners = {
	sawariDhaniName: string;
	sanchalakName: string;
	phone: string;
	ownerAddress: string;
	branch: string;
	owners: Array<Record<string, unknown>>;
};

export type ReconciliationLookupResult =
	| {
			type: 'RESOURCE_MISSING';
			tqmsVehicle: BillingVehicle;
			hasBillingHistory: boolean;
			v2?: ReconciliationV2LookupMetadata;
	  }
	| {
			type: 'MATCHED';
			billingVehicle: BillingVehicle;
			tqmsVehicle: BillingVehicle | null;
			billingResource: VehicleResourceDocument;
			diffs: ReconciliationFieldDiff[];
			cacheUpdated?: boolean;
			v2?: ReconciliationV2LookupMetadata;
	  }
	| {
			type: 'RECONCILIATION_REQUIRED';
			billingVehicle: BillingVehicle;
			tqmsVehicle: BillingVehicle;
			billingResource: VehicleResourceDocument;
			diffs: ReconciliationFieldDiff[];
			receipts?: ReceiptRecord[];
			v2?: ReconciliationV2LookupMetadata;
	  };

export type ReconciliationDecisionInput = {
	option: ReconciliationOption;
	reason: string;
	performedBy: string;
};
