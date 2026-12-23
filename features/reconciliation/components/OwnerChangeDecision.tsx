import { createPortal } from 'react-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { BillingVehicle } from '@/features/billing/model/types';
import { toNepaliDigits } from '@/utils/numbers';
import type { OwnerChangeType, ReconciliationFieldDiff } from '../types/reconciliation.types';

type OwnerChangeDecisionProps = {
	billingVehicle: BillingVehicle;
	tqmsVehicle: BillingVehicle;
	changedOwnerDiffs?: ReconciliationFieldDiff[];
	value: OwnerChangeType | null;
	isSubmitting?: boolean;
	errorMessage?: string | null;
	onChange: (value: OwnerChangeType) => void;
	onCancel: () => void;
	onSave: () => void;
};

function ownerIdentifier(owner: Record<string, unknown>): string {
	const identifier = owner.OwnerId ?? owner.ownerId ?? owner.DhaniId ?? owner.dhaniId ?? owner.Id ?? owner.id;
	return identifier === undefined || identifier === null || String(identifier).trim() === ''
		? 'उपलब्ध छैन'
		: String(identifier);
}

function ownerText(value: unknown): string {
	if (typeof value === 'string') return value.trim();
	if (typeof value === 'number' && Number.isFinite(value)) return String(value);
	return '';
}

function OwnerSummary({ label, vehicle }: { label: string; vehicle: BillingVehicle }) {
	const rawOwners = vehicle.resourceContent.Owners ?? vehicle.resourceContent.owners;
	const owners = Array.isArray(rawOwners)
		? rawOwners.filter((owner): owner is Record<string, unknown> => (
			Boolean(owner) && typeof owner === 'object' && !Array.isArray(owner)
		))
		: [];
	const ownerRows = owners.length
		? owners.map((owner, index) => {
			const name = String(owner.Name ?? owner.name ?? '').trim() || '—';
			const isDhani = name.toLocaleLowerCase() === vehicle.ownerName.toLocaleLowerCase();
			const isOperator = name.toLocaleLowerCase() === vehicle.operatorName?.toLocaleLowerCase();
			const role = owners.length === 1
				? 'धनी/संचालकको नाम'
				: owners.length > 2
					? (index === 0 ? 'संचालकको नाम' : index === 1 ? 'सवारी धनी' : `धनी (${toNepaliDigits(index + 1)})`)
					: (isOperator && !isDhani ? 'संचालकको नाम' : 'धनीको नाम');
			return {
				role,
				name,
				id: ownerIdentifier(owner),
				phone: ownerText(owner.Phone ?? owner.phone),
				address: ownerText(owner.Address ?? owner.address),
			};
		})
		: [
			...(vehicle.operatorName && vehicle.operatorName !== vehicle.ownerName
				? [{
					role: 'संचालकको नाम',
					name: vehicle.operatorName,
					id: 'उपलब्ध छैन',
					phone: '',
					address: '',
				}]
				: []),
			{
				role: vehicle.operatorName && vehicle.operatorName !== vehicle.ownerName
					? 'धनीको नाम'
					: 'धनी/संचालकको नाम',
				name: vehicle.ownerName || '—',
				id: 'उपलब्ध छैन',
				phone: vehicle.phone?.trim() ?? '',
				address: vehicle.ownerAddress?.trim() ?? '',
			},
		];
	return (
		<div className="min-w-0 space-y-1.5">
			<h4 className="text-xs font-medium text-muted-foreground">{label}</h4>
			<div className="max-h-40 space-y-2 overflow-y-auto pr-1">
				{ownerRows.map((owner, index) => (
					<div key={`${owner.role}-${owner.name}-${index}`} className="text-sm leading-5">
						<p className="break-words">{owner.role}: {owner.name}</p>
						<p className="break-words text-xs text-muted-foreground">धनी ID: {owner.id}</p>
						{owner.phone ? (
							<p className="break-words text-xs text-muted-foreground">फोन: {owner.phone}</p>
						) : null}
						{owner.address ? (
							<p className="break-words text-xs text-muted-foreground">ठेगाना: {owner.address}</p>
						) : null}
					</div>
				))}
			</div>
		</div>
	);
}

export function OwnerChangeDecision({
	billingVehicle,
	tqmsVehicle,
	changedOwnerDiffs = [],
	value,
	isSubmitting = false,
	errorMessage = null,
	onChange,
	onCancel,
	onSave,
}: OwnerChangeDecisionProps) {
	const visibleChangedDiffs = (() => {
		const nonBranchChanged = changedOwnerDiffs.filter((diff) => diff.isChanged && diff.key !== 'branch');
		const fieldLevel = nonBranchChanged.filter((diff) => diff.key !== 'owners');
		return fieldLevel.length > 0 ? fieldLevel : nonBranchChanged;
	})();

	const modal = (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
			<Card
				role="dialog"
				aria-modal="true"
				aria-labelledby="owner-change-title"
				className="flex max-h-[calc(100dvh-2rem)] w-full max-w-xl flex-col gap-4 overflow-hidden border-border/80 p-5 shadow-xl"
			>
				<header className="shrink-0">
					<h3 id="owner-change-title" className="text-lg font-semibold">धनीको विवरण परिवर्तन</h3>
					<p className="mt-1 text-sm text-muted-foreground">
						यो नाम सुधार हो वा धनी परिवर्तन हो, छान्नुहोस्। सदस्य नम्बर र पुराना रसिद बदलिने छैनन्।
					</p>
				</header>
				<div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
					<div className="grid gap-4 rounded-md border border-border/70 p-3 sm:grid-cols-2">
						<OwnerSummary label="पहिलेको नाम" vehicle={billingVehicle} />
						<OwnerSummary label="हालको नाम" vehicle={tqmsVehicle} />
					</div>
					{visibleChangedDiffs.length > 0 ? (
						<div className="space-y-1.5 rounded-md border border-amber-200/80 bg-amber-50/70 p-3">
							<p className="text-xs font-medium text-amber-950">परिवर्तित धनी विवरण</p>
							<div className="space-y-1">
								{visibleChangedDiffs.map((diff) => (
									<div key={diff.key} className="text-xs leading-relaxed text-amber-950">
										<span className="font-medium">{diff.label}:</span>{' '}
										<span className="line-through opacity-75">{diff.billingValue || '—'}</span>{' '}
										<span>→</span>{' '}
										<span className="font-semibold">{diff.tqmsValue || '—'}</span>
									</div>
								))}
							</div>
						</div>
					) : null}
					<fieldset className="space-y-2">
						<legend className="text-sm font-medium">परिवर्तनको प्रकार</legend>
						<label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm">
							<input
								type="radio"
								name="owner-change-type"
								value="NAME_CORRECTION"
								checked={value === 'NAME_CORRECTION'}
								onChange={() => onChange('NAME_CORRECTION')}
							/>
							नाम सच्याइएको हो
						</label>
						<label className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm">
							<input
								type="radio"
								name="owner-change-type"
								value="OWNERSHIP_TRANSFER"
								checked={value === 'OWNERSHIP_TRANSFER'}
								onChange={() => onChange('OWNERSHIP_TRANSFER')}
							/>
							धनी परिवर्तन भएको हो
						</label>
					</fieldset>
					{errorMessage ? (
						<p role="alert" className="text-sm text-destructive">{errorMessage}</p>
					) : null}
				</div>
				<div className="flex shrink-0 justify-end gap-2 border-t border-border/70 pt-3">
					<Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>रद्द गर्नुहोस्</Button>
					<Button type="button" onClick={onSave} disabled={!value || isSubmitting}>निर्णय सुरक्षित गर्नुहोस्</Button>
				</div>
			</Card>
		</div>
	);

	return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
