'use client';

import { useState } from 'react';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type {
	ReconciliationFieldDiff,
	ReconciliationOption,
	OwnerChangeType,
} from '../types/reconciliation.types';
import { ReconciliationActions } from './ReconciliationActions';
import { ReconciliationComparisonTable } from './ReconciliationComparisonTable';
import { ReconciliationDecisionOptions } from './ReconciliationDecisionOptions';
import { ReconciliationReasonField } from './ReconciliationReasonField';
import { ReconciliationValidationMessage } from './ReconciliationValidationMessage';
import { hasReconciliationHistory, ReconciliationMemberHistory } from './ReconciliationMemberHistory';
import { VehicleReconciliationHeader } from './VehicleReconciliationHeader';
import { VehicleReconciliationWarning } from './VehicleReconciliationWarning';
import { OwnerChangeDecision } from './OwnerChangeDecision';
import {
	isOwnerIdentityReconciliationDiff,
	isOwnerReconciliationDiff,
} from '../utils/reconciliation-helpers';

export type VehicleReconciliationViewProps = {
	billingVehicle: BillingVehicle;
	tqmsVehicle: BillingVehicle;
	billingResource: VehicleResourceDocument;
	diffs: ReconciliationFieldDiff[];
	receipts: ReceiptRecord[];
	isLoadingReceipts: boolean;
	receiptsError: string | null;
	isSubmitting: boolean;
	canConfirmNumberChange?: boolean;
	canReconcile?: boolean;
	conflictMessage?: string | null;
	onCancel: () => void;
	onConfirm: (option: ReconciliationOption | null, ownerChangeType: OwnerChangeType | null, reason: string) => Promise<void> | void;
};

export function VehicleReconciliationView({
	billingVehicle,
	tqmsVehicle,
	billingResource,
	diffs,
	receipts,
	isLoadingReceipts,
	receiptsError,
	isSubmitting,
	canConfirmNumberChange = true,
	canReconcile = true,
	conflictMessage = null,
	onCancel,
	onConfirm,
}: VehicleReconciliationViewProps) {
	const [selectedOption, setSelectedOption] = useState<ReconciliationOption | null>(null);
	const [reason, setReason] = useState('');
	const [ownerChangeType, setOwnerChangeType] = useState<OwnerChangeType | null>(null);
	const [isOwnerDecisionOpen, setIsOwnerDecisionOpen] = useState(true);
	const [validationError, setValidationError] = useState<string | null>(null);

	const ownerDiffs = diffs.filter(isOwnerReconciliationDiff);
	const ownerIdentityDiffs = diffs.filter((diff) => (
		isOwnerIdentityReconciliationDiff(diff, billingVehicle, tqmsVehicle)
	));
	const changedOwnerIdentity = ownerIdentityDiffs.some((diff) => diff.isChanged);
	const tableDiffs = diffs.filter((diff) => (
		!isOwnerIdentityReconciliationDiff(diff, billingVehicle, tqmsVehicle)
	));
	const changedTableDetails = tableDiffs.some((diff) => diff.isChanged);
	const changedDiffs = diffs.filter((diff) => diff.isChanged);
	const hasVehicleNumberChange = diffs.some((diff) => diff.key === 'vehicleNumber' && diff.isChanged);
	const isNumberChangeBlocked = hasVehicleNumberChange && !canConfirmNumberChange;
	const isUpdateTqmsBlocked = selectedOption === 'UPDATE_TQMS' && !canReconcile;
	const showHistory = hasReconciliationHistory(billingVehicle, billingResource, receipts, tqmsVehicle);
	const showHistoryStatus = isLoadingReceipts || Boolean(receiptsError);

	const handleSelectOption = (option: ReconciliationOption) => {
		if (option === 'UPDATE_TQMS' && !canReconcile) {
			setValidationError('TQMS विवरण अद्यावधिक गर्न सवारी विवरण मिलान (VehicleResource:RECONCILE) अनुमति आवश्यक छ। कृपया "पुरानो बिलिङ कायम" छान्नुहोस् वा प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।');
			return;
		}
		setSelectedOption(option);
		setValidationError(null);
	};

	const handleReasonChange = (nextReason: string) => {
		setReason(nextReason);
		if (validationError) setValidationError(null);
	};

	const handleSubmit = async () => {
		if (isNumberChangeBlocked) {
			setValidationError('सवारी नम्बर परिवर्तन पुष्टि गर्ने अधिकार तपाईंलाई छैन। कृपया प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।');
			return;
		}
		if (isUpdateTqmsBlocked) {
			setValidationError('TQMS विवरण अद्यावधिक गर्न सवारी विवरण मिलान (VehicleResource:RECONCILE) अनुमति आवश्यक छ। कृपया "पुरानो बिलिङ कायम" छान्नुहोस् वा प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।');
			return;
		}
		if (changedTableDetails && !selectedOption) {
			setValidationError('सवारी विवरणका लागि अगाडि बढ्ने विकल्प छान्नुहोस्।');
			return;
		}

		if (changedOwnerIdentity && !ownerChangeType) {
			setValidationError('धनी विवरणको परिवर्तन प्रकार छान्नुहोस्।');
			return;
		}

		if (selectedOption === 'UPDATE_TQMS' && reason.trim().length < 3) {
			setValidationError('विवरण अद्यावधिक गर्नका लागि कम्तीमा ३ अक्षरको कारण वा कैफियत उल्लेख गर्नुपर्छ।');
			return;
		}

		setValidationError(null);
		try {
			await onConfirm(
				selectedOption,
				ownerChangeType,
				reason.trim() || (ownerChangeType === 'OWNERSHIP_TRANSFER'
					? 'TQMS अनुसार धनी परिवर्तन पुष्टि'
					: ownerChangeType === 'NAME_CORRECTION' ? 'TQMS अनुसार धनीको नाम सच्याइयो' : ''),
			);
		} catch (err) {
			setValidationError(err instanceof Error ? err.message : 'निर्णय सुरक्षित गर्न सकिएन।');
		}
	};

	return (
		<div className="mx-auto w-full max-w-5xl space-y-4 py-2">
			<VehicleReconciliationHeader
				vehicleNumber={tqmsVehicle.vehicleNumber || billingVehicle.vehicleNumber}
				changedFieldCount={changedDiffs.length}
				isSubmitting={isSubmitting}
				onCancel={onCancel}
			/>
			{conflictMessage ? (
				<p
					role="alert"
					className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950"
				>
					{conflictMessage}
				</p>
			) : null}
			<VehicleReconciliationWarning />
			{showHistory || showHistoryStatus ? (
				<ReconciliationMemberHistory
					billingVehicle={billingVehicle}
					tqmsVehicle={tqmsVehicle}
					billingResource={billingResource}
					receipts={receipts}
					isLoading={isLoadingReceipts}
					error={receiptsError}
				/>
			) : null}
			{tableDiffs.some((diff) => !showHistory || diff.isChanged) ? (
				<ReconciliationComparisonTable diffs={tableDiffs} showChangedOnly={!showHistory} />
			) : null}
			{changedTableDetails ? (
				<ReconciliationDecisionOptions
					selectedOption={selectedOption}
					canReconcile={canReconcile}
					onSelect={handleSelectOption}
				/>
			) : null}
			{!canReconcile ? (
				<p
					role="alert"
					className="rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-950"
				>
					TQMS विवरण अद्यावधिक गर्न सवारी विवरण मिलान (VehicleResource:RECONCILE) अनुमति आवश्यक छ। कृपया &ldquo;पुरानो बिलिङ कायम&rdquo; प्रयोग गर्नुहोस् वा प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।
				</p>
			) : null}
			{selectedOption === 'UPDATE_TQMS' && canReconcile && (
				<ReconciliationReasonField reason={reason} onReasonChange={handleReasonChange} />
			)}
			<ReconciliationValidationMessage message={validationError} />
			{isNumberChangeBlocked ? (
				<p
					role="alert"
					className="rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-950"
				>
					सवारी नम्बर परिवर्तन पुष्टि गर्ने अधिकार तपाईंलाई छैन। कृपया प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।
				</p>
			) : null}
			{changedTableDetails ? (
				<ReconciliationActions
					isSubmitting={isSubmitting}
					canConfirm={Boolean(
						selectedOption
						&& !isUpdateTqmsBlocked
						&& (!changedOwnerIdentity || ownerChangeType)
						&& !isNumberChangeBlocked,
					)}
					onCancel={onCancel}
					onConfirm={() => void handleSubmit()}
				/>
			) : null}
			{changedOwnerIdentity && !changedTableDetails && isSubmitting ? (
				<p role="status" className="text-center text-sm text-muted-foreground">धनीको निर्णय सुरक्षित हुँदैछ...</p>
			) : null}
			{changedOwnerIdentity && isOwnerDecisionOpen ? (
				<OwnerChangeDecision
					billingVehicle={billingVehicle}
					tqmsVehicle={tqmsVehicle}
					changedOwnerDiffs={ownerDiffs.filter((diff) => diff.isChanged)}
					value={ownerChangeType}
					isSubmitting={isSubmitting}
					errorMessage={!changedTableDetails
						? (validationError || (!canReconcile
							? 'TQMS विवरण अद्यावधिक गर्न सवारी विवरण मिलान (VehicleResource:RECONCILE) अनुमति आवश्यक छ। कृपया प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।'
							: null))
						: null}
					onChange={(value) => {
						setOwnerChangeType(value);
						setValidationError(null);
					}}
					onCancel={onCancel}
					onSave={() => {
						if (!ownerChangeType || isSubmitting) return;
						setValidationError(null);
						if (changedTableDetails) {
							setIsOwnerDecisionOpen(false);
							return;
						}
						if (!canReconcile) {
							setValidationError('TQMS विवरण अद्यावधिक गर्न सवारी विवरण मिलान (VehicleResource:RECONCILE) अनुमति आवश्यक छ। कृपया प्रशासक (Admin) सँग सम्पर्क गर्नुहोस्।');
							return;
						}
						void (async () => {
							try {
								await onConfirm(
									null,
									ownerChangeType,
									ownerChangeType === 'OWNERSHIP_TRANSFER'
										? 'TQMS अनुसार धनी परिवर्तन पुष्टि'
										: 'TQMS अनुसार धनीको नाम सच्याइयो',
								);
								setIsOwnerDecisionOpen(false);
							} catch (err) {
								setValidationError(err instanceof Error ? err.message : 'निर्णय सुरक्षित गर्न सकिएन।');
							}
						})();
					}}
				/>
			) : null}
		</div>
	);
}
