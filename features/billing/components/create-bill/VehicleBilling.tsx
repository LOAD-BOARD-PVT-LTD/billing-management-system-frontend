import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import {
	filterBranchesByAssignedBranch,
	resolveBillingAssignedBranchRestriction,
} from '@/features/billing/utils/billing-branch-access';
import type { FiscalYear } from '@/features/billing-rules/model/types';
import type { BillingVehicle } from '@/features/billing/model/types';
import type { BillDetails } from '@/features/billing/model/bill.types';
import {
	bikramSambatToGregorian,
	formatBikramSambatDate,
	parseBikramSambatDate,
} from '@/utils/nepali-calender-dates/nepali-date';
import {
	formatFiscalYearForDisplay,
	getFiscalYearInputDateRange,
} from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import {
	resolveReceiptAutoPeriodToDateBs,
	type ReceiptPeriodEndStrategy,
} from '@/lib/receipts/period';

function parseDate(value: string): Date | undefined {
	const normalizedValue = value.trim();
	const bsDate = parseBikramSambatDate(normalizedValue);
	if (bsDate) return bikramSambatToGregorian(bsDate);

	const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(normalizedValue);
	if (!match) return undefined;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const date = new Date(year, month - 1, day);
	return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
		? date
		: undefined;
}

function parseGregorianDate(value: string): Date | undefined {
		const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(value.trim());
		if (!match) return undefined;
		const year = Number(match[1]);
		const month = Number(match[2]);
		const day = Number(match[3]);
		const date = new Date(year, month - 1, day);
		return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
			? date
			: undefined;
}

export function resolveFiscalYearStartDate(fiscalYear: FiscalYear | undefined): Date | undefined {
	if (!fiscalYear) return undefined;
	const directStart = fiscalYear.startDate ? parseGregorianDate(fiscalYear.startDate) : undefined;
	if (directStart) return directStart;
	const label = fiscalYear.code ?? fiscalYear.name;
	if (!label) return undefined;
	const range = getFiscalYearInputDateRange(label);
	return range?.from ? parseGregorianDate(range.from) : undefined;
}

type VehicleBillingProps = {
	vehicle: BillingVehicle;
	fiscalYears: FiscalYear[];
	selectedFiscalYear: string;
	isLoadingBillingRules: boolean;
	billingRulesError: string | null;
	billingMonths: number;
	hasRecurringRule: boolean;
	periodEndStrategy: ReceiptPeriodEndStrategy | null;
	defaultPeriodEndStrategy?: ReceiptPeriodEndStrategy | null;
	lockPeriodEndToFiscalYearEnd?: boolean;
	onFiscalYearChange: (id: string) => void;
	onBillingMonthsChange?: (months: number) => void;
	onReloadBillingRules: () => void;
	onBillingDetailsChange: (details: BillDetails) => void;
	assignedBranchId?: string | null;
	defaultBranchId?: string | null;
	userRole?: string | null;
};

export const VehicleBilling = memo(function VehicleBilling({
	vehicle,
	fiscalYears,
	selectedFiscalYear,
	isLoadingBillingRules,
	billingRulesError,
	billingMonths,
	hasRecurringRule,
	periodEndStrategy,
	defaultPeriodEndStrategy = null,
	lockPeriodEndToFiscalYearEnd = false,
	onFiscalYearChange,
	onBillingMonthsChange,
	onReloadBillingRules,
	onBillingDetailsChange,
	assignedBranchId,
	defaultBranchId,
	userRole,
}: VehicleBillingProps) {
	const [billingDate] = useState<Date>(() => new Date());
	const [periodStart, setPeriodStart] = useState<Date | undefined>(() => parseDate(vehicle.periodStart) ?? new Date());
	const [periodEnd, setPeriodEnd] = useState<Date | undefined>(() => parseDate(vehicle.periodEnd) ?? new Date());
	const [periodEndManuallyEdited, setPeriodEndManuallyEdited] = useState(false);
	const [selectedBranchId, setSelectedBranchId] = useState('');
	const previousFiscalYearRef = useRef(selectedFiscalYear);
	const fiscalYearValue = selectedFiscalYear;
	const activeFiscalYear = fiscalYears.find((fiscalYear) => fiscalYear.id === fiscalYearValue);
	const { records: branches, isLoading: isLoadingBranches, loadError: branchError, reload: reloadBranches } = useBranches();
	const activeBranches = useMemo(
		() => branches.filter((branch) => branch.status === 'ACTIVE'),
		[branches],
	);
	const effectiveAssignedBranchId = resolveBillingAssignedBranchRestriction(assignedBranchId, userRole);
	const billingBranches = useMemo(
		() => filterBranchesByAssignedBranch(activeBranches, effectiveAssignedBranchId, userRole),
		[activeBranches, effectiveAssignedBranchId, userRole],
	);
	const vehicleBranch = vehicle.branch.trim().toLocaleLowerCase();
	const matchedBranch = activeBranches.find((branch) =>
		[branch.name, branch.code].some((value) => value.trim().toLocaleLowerCase() === vehicleBranch),
	);
	const hasAssignedBranch = Boolean(effectiveAssignedBranchId);
	const assignedBranch = billingBranches[0];
	const normalizedDefaultBranchId = defaultBranchId?.trim() ?? '';
	const defaultBranch = normalizedDefaultBranchId
		? billingBranches.find((branch) => branch.id === normalizedDefaultBranchId)
		: undefined;
	const branchValue = hasAssignedBranch
		? assignedBranch?.id ?? ''
		: selectedBranchId || defaultBranch?.id || matchedBranch?.id || billingBranches[0]?.id || '';
	const selectedBranch = billingBranches.find((branch) => branch.id === branchValue);
	const toDateValue = (date: Date | undefined) => (date
		? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
		: '');
	const effectivePeriodEndStrategy = periodEndStrategy ?? defaultPeriodEndStrategy;

	useEffect(() => {
		const previousFiscalYear = previousFiscalYearRef.current;
		previousFiscalYearRef.current = selectedFiscalYear;
		setPeriodEndManuallyEdited(false);

		if (!previousFiscalYear || !selectedFiscalYear || previousFiscalYear === selectedFiscalYear) {
			return;
		}
		const fiscalYearStart = resolveFiscalYearStartDate(activeFiscalYear);
		if (!fiscalYearStart) return;
		setPeriodStart(fiscalYearStart);
		setPeriodEnd(fiscalYearStart);
	}, [selectedFiscalYear, activeFiscalYear]);

	useEffect(() => {
		if (lockPeriodEndToFiscalYearEnd) {
			setPeriodEndManuallyEdited(false);
		}
	}, [lockPeriodEndToFiscalYearEnd]);

	useEffect(() => {
		if (!periodStart || !effectivePeriodEndStrategy || (periodEndManuallyEdited && !lockPeriodEndToFiscalYearEnd)) return;
		if (effectivePeriodEndStrategy === 'FISCAL_YEAR_END' && activeFiscalYear?.endDate) {
			const fiscalYearEnd = parseGregorianDate(activeFiscalYear.endDate);
			if (fiscalYearEnd) {
				setPeriodEnd((current) => (
					current?.getTime() === fiscalYearEnd.getTime() ? current : fiscalYearEnd
				));
				return;
			}
		}
		const periodToBs = resolveReceiptAutoPeriodToDateBs({
			periodFromBs: formatBikramSambatDate(periodStart),
			billingMonths,
			periodEndStrategy: effectivePeriodEndStrategy,
			hasRecurringRule: hasRecurringRule || effectivePeriodEndStrategy === 'END_OF_MONTH',
			advanceMatchStartDay: hasRecurringRule && effectivePeriodEndStrategy === 'MATCH_START_DAY',
			periodToDateManuallyEdited: periodEndManuallyEdited,
			currentPeriodToBs: periodEnd ? formatBikramSambatDate(periodEnd) : '',
			selectedFiscalYear: activeFiscalYear?.code ?? activeFiscalYear?.name,
			enforceFiscalYearEnd: Boolean(lockPeriodEndToFiscalYearEnd),
		});
		const periodToDate = parseBikramSambatDate(periodToBs);
		if (periodToDate) {
			const nextPeriodEnd = bikramSambatToGregorian(periodToDate);
			setPeriodEnd((current) => (
				current?.getTime() === nextPeriodEnd.getTime() ? current : nextPeriodEnd
			));
		}
	}, [billingMonths, effectivePeriodEndStrategy, hasRecurringRule, lockPeriodEndToFiscalYearEnd, periodEnd, periodEndManuallyEdited, periodStart, activeFiscalYear?.code, activeFiscalYear?.endDate, activeFiscalYear?.name]);

	useEffect(() => {
		onBillingDetailsChange({
			branchId: branchValue,
			branchName: selectedBranch?.name ?? '',
			branchCode: selectedBranch?.code ?? '',
			branchAddress: selectedBranch?.address ?? '',
			branchPhone: selectedBranch?.phone ?? '',
			branchContactPerson: selectedBranch?.contactPerson ?? '',
			allowManualReceiptAmountOverride: selectedBranch?.allowManualReceiptAmountOverride ?? false,
			fiscalYear: activeFiscalYear?.name ?? activeFiscalYear?.id ?? '',
			fiscalYearName: activeFiscalYear?.name ?? '',
			billingDate: toDateValue(billingDate),
			periodStart: toDateValue(periodStart),
			periodEnd: toDateValue(periodEnd),
			billingMonths: 0,
		});
	}, [
		billingDate,
		branchValue,
		onBillingDetailsChange,
		periodEnd,
		periodStart,
		selectedBranch?.name,
		selectedBranch?.code,
		selectedBranch?.address,
		selectedBranch?.phone,
		selectedBranch?.contactPerson,
		selectedBranch?.allowManualReceiptAmountOverride,
		activeFiscalYear?.id,
		activeFiscalYear?.name,
	]);

	return (
		<section className="rounded-md border border-border bg-card">
			<div className="grid gap-x-2 gap-y-1 p-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
				<label className="space-y-0.5 text-xs text-muted-foreground">
					शाखा
					<Select value={branchValue} onValueChange={setSelectedBranchId} disabled={isLoadingBranches || Boolean(branchError) || billingBranches.length === 0 || hasAssignedBranch}>
						<SelectTrigger aria-label="बिलिङ शाखा छान्नुहोस्" className="h-7 rounded-md px-2 py-0 text-sm">
							{isLoadingBranches
								? <span className="flex items-center gap-2"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />शाखा लोड हुँदैछ...</span>
								: <SelectValue placeholder="बिलिङ शाखा छान्नुहोस्" />}
						</SelectTrigger>
						<SelectContent>
							{billingBranches.map((branch) => (
								<SelectItem key={branch.id} value={branch.id}>
									{branch.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					{branchError ? (
						<span role="alert" className="block text-xs text-destructive">
							{branchError}
							<Button type="button" variant="link" size="xs" className="ml-1 h-auto p-0" onClick={() => void reloadBranches()}>
								पुनः प्रयास
							</Button>
						</span>
					) : !isLoadingBranches && hasAssignedBranch && billingBranches.length === 0 ? (
						<span role="alert" className="block text-xs text-destructive">तपाईंलाई तोकिएको सक्रिय शाखा उपलब्ध छैन। बिलिङ गर्न प्रशासकसँग सम्पर्क गर्नुहोस्।</span>
					) : !isLoadingBranches && billingBranches.length === 0 ? (
						<span role="status" className="block text-xs text-muted-foreground">कुनै सक्रिय शाखा उपलब्ध छैन।</span>
					) : null}
				</label>
				<label className="space-y-0.5 text-xs text-muted-foreground">
					वित्तीय वर्ष
					<Select
						value={fiscalYearValue}
						onValueChange={onFiscalYearChange}
						disabled={isLoadingBillingRules || fiscalYears.length === 0}
					>
						<SelectTrigger aria-label="वित्तीय वर्ष छान्नुहोस्" className="h-7 rounded-md px-2 py-0 text-sm">
							{isLoadingBillingRules && fiscalYears.length === 0
								? <span className="flex items-center gap-2"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />वित्तीय वर्ष लोड हुँदैछ...</span>
								: (
									<SelectValue placeholder="वित्तीय वर्ष छान्नुहोस्">
										{activeFiscalYear && (
											<span>{formatFiscalYearForDisplay(activeFiscalYear.name)}</span>
										)}
									</SelectValue>
								)}
						</SelectTrigger>
						<SelectContent>
							{fiscalYears.map((fiscalYear) => (
								<SelectItem key={fiscalYear.id} value={fiscalYear.id}>
									{formatFiscalYearForDisplay(fiscalYear.name)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					{billingRulesError && fiscalYears.length === 0 ? (
						<span role="alert" className="block text-xs text-destructive">
							वित्तीय वर्ष लोड गर्न सकिएन: {billingRulesError}
							<Button type="button" variant="link" size="xs" className="ml-1 h-auto p-0" onClick={onReloadBillingRules}>
								पुनः प्रयास
							</Button>
						</span>
					) : !isLoadingBillingRules && fiscalYears.length === 0 ? (
						<span role="status" className="block text-xs text-muted-foreground">Billing Rules response मा वित्तीय वर्ष उपलब्ध छैन।</span>
					) : null}
				</label>
				<label className="space-y-0.5 text-xs text-muted-foreground">
					भुक्तानी मिति
					<NepaliDatePicker
						value={billingDate}
						isDisabled
						placeholder="भुक्तानी मिति छान्नुहोस्"
						className="h-7 rounded-md"
					/>
				</label>
				<label className="space-y-0.5 text-xs text-muted-foreground">
					देखि
					<NepaliDatePicker
						value={periodStart}
						onChange={(date) => {
							setPeriodStart(date);
							setPeriodEndManuallyEdited(false);
							if (date && periodEnd && date > periodEnd) setPeriodEnd(undefined);
						}}
						placeholder="सुरु मिति छान्नुहोस्"
						className="h-7 rounded-md"
					/>
				</label>
				<label className="space-y-0.5 text-xs text-muted-foreground">
					सम्म
					<NepaliDatePicker
						value={periodEnd}
						onChange={(date) => {
							setPeriodEnd(date);
							setPeriodEndManuallyEdited(date !== undefined);
						}}
						fromDate={periodStart}
						isDisabled={Boolean(lockPeriodEndToFiscalYearEnd)}
						placeholder="अन्त्य मिति छान्नुहोस्"
						className="h-7 rounded-md"
					/>
					{lockPeriodEndToFiscalYearEnd ? (
						<span className="block text-[10px] font-medium text-primary">
							आर्थिक वर्ष अन्त्यसम्म मान्य
						</span>
					) : null}
				</label>
				<label className="space-y-0.5 text-xs text-muted-foreground">
					बिलिङ महिना
					<Input
						aria-label="बिलिङ महिना"
						type="number"
						min="1"
						max="12"
						value={billingMonths}
						disabled={Boolean(lockPeriodEndToFiscalYearEnd)}
						onChange={(event) => {
							const next = Math.max(1, Math.min(12, Number(event.target.value) || 1));
							setPeriodEndManuallyEdited(false);
							onBillingMonthsChange?.(next);
						}}
						className="h-7 rounded-md px-2 py-0 text-sm tabular-nums"
					/>
				</label>
			</div>
		</section>
	);
});
