'use client';

import { Filter, FilterX, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { VehicleTypeMultiSelect } from '@/features/reports/components/VehicleTypeMultiSelect';
import {
	getDatePresetRange,
	type ArrearsFiltersState,
	type ComplianceStatusFilter,
	type DatePreset,
	type UnpaidAge,
} from '@/features/vehicle/compliance/utils/arrears-filters';

const DATE_PRESETS: { value: DatePreset; label: string }[] = [
	{ value: 'all', label: 'सबै मिति' },
	{ value: 'today', label: 'आज' },
	{ value: 'yesterday', label: 'हिजो' },
	{ value: 'thisWeek', label: 'यो हप्ता' },
	{ value: 'thisMonth', label: 'यो महिना' },
	{ value: 'custom', label: 'आफैं छान्ने' },
];

const AGE_OPTIONS: { value: UnpaidAge; label: string }[] = [
	{ value: 'all', label: 'सबै अवधि' },
	{ value: '0-30', label: '0-30 days' },
	{ value: '31-90', label: '31-90 days' },
	{ value: '91-180', label: '91-180 days' },
	{ value: '180+', label: '180+ days' },
];

const STATUS_OPTIONS: { value: ComplianceStatusFilter; label: string }[] = [
	{ value: 'all', label: 'सबै अवस्था' },
	{ value: 'expired', label: 'म्याद सकिएको' },
	{ value: 'valid', label: 'वैध' },
	{ value: 'unknown', label: 'अज्ञात' },
];

function toLocalDateValue(value: string): Date | undefined {
	if (!value) return undefined;
	const [year, month, day] = value.split('-').map(Number);
	return new Date(year, month - 1, day);
}

function fromLocalDateValue(date: Date | undefined): string {
	if (!date) return '';
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

interface VehicleComplianceFiltersProps {
	filters: ArrearsFiltersState;
	vehicleTypes: readonly string[];
	branches: readonly string[];
	isDocumentView: boolean;
	hasFilters: boolean;
	onUpdate: <K extends keyof ArrearsFiltersState>(key: K, value: ArrearsFiltersState[K]) => void;
	onClear: () => void;
}

export function VehicleComplianceFilters({
	filters,
	vehicleTypes,
	branches,
	isDocumentView,
	hasFilters,
	onUpdate,
	onClear,
}: VehicleComplianceFiltersProps) {
	const updateDatePreset = (preset: DatePreset) => {
		onUpdate('datePreset', preset);
		if (preset === 'custom') return;
		const range = getDatePresetRange(preset);
		onUpdate('dateFrom', range.from);
		onUpdate('dateTo', range.to);
	};

	const isCustomDatePreset = filters.datePreset === 'custom';

	const updateDate = (key: 'dateFrom' | 'dateTo', date: Date | undefined) => {
		if (!isDocumentView && !isCustomDatePreset) return;
		onUpdate(key, fromLocalDateValue(date));
	};

	return (
		<Card className="space-y-3 rounded-lg border-border/80 p-3 shadow-sm sm:p-4">
			<div className="flex items-center justify-between gap-2">
				<h2 className="flex items-center gap-2 font-semibold">
					<Filter aria-hidden="true" className="size-4 text-muted-foreground" />
					फिल्टर गर्नुहोस्
				</h2>
				{hasFilters ? (
					<Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs" onClick={onClear}>
						<FilterX aria-hidden="true" className="size-4" />
						फिल्टर हटाउनुहोस्
					</Button>
				) : null}
			</div>

			<div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
				<div className="relative min-w-0">
					<Search
						aria-hidden="true"
						className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
					/>
					<Input
						value={filters.search}
						onChange={(event) => onUpdate('search', event.target.value)}
						placeholder="खोज्नुहोस्"
						aria-label="सवारी, धनी वा फोन खोज्नुहोस्"
						className="h-9 pl-8"
					/>
				</div>
				<VehicleTypeMultiSelect
					id="compliance-vehicle-type-filter"
					label="सवारी साधन प्रकार"
					options={vehicleTypes}
					selected={filters.vehicleTypes}
					onChange={(next) => onUpdate('vehicleTypes', next)}
					compact
					className="min-w-0 [&>label]:sr-only"
					triggerClassName="h-9"
				/>
				<Select
					value={filters.phoneFilter}
					onValueChange={(value) => onUpdate('phoneFilter', value as ArrearsFiltersState['phoneFilter'])}
				>
					<SelectTrigger className="h-9 min-w-0">
						<SelectValue placeholder="फोन स्थिति" />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">फोन स्थिति</SelectItem>
						<SelectItem value="hasPhone">फोन</SelectItem>
						<SelectItem value="noPhone">फोन छैन</SelectItem>
					</SelectContent>
				</Select>
			</div>

			<div className={`grid gap-2 sm:grid-cols-2 ${isDocumentView ? '' : 'xl:grid-cols-3'}`}>
				{!isDocumentView ? (
					<Select value={filters.datePreset} onValueChange={(value) => updateDatePreset(value as DatePreset)}>
						<SelectTrigger className="h-9 min-w-0" aria-label="भुक्तानी मिति अवधि">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{DATE_PRESETS.map((preset) => (
								<SelectItem key={preset.value} value={preset.value}>{preset.label}</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : null}
				<NepaliDatePicker
					id="compliance-payment-date-from"
					value={toLocalDateValue(filters.dateFrom)}
					onChange={(date) => updateDate('dateFrom', date)}
					isDisabled={!isDocumentView && !isCustomDatePreset}
					placeholder="देखि मिति"
					aria-label="देखि मिति"
					className="h-9 min-w-0"
				/>
				<NepaliDatePicker
					id="compliance-payment-date-to"
					value={toLocalDateValue(filters.dateTo)}
					onChange={(date) => updateDate('dateTo', date)}
					isDisabled={!isDocumentView && !isCustomDatePreset}
					placeholder="सम्म मिति"
					aria-label="सम्म मिति"
					className="h-9 min-w-0"
				/>
			</div>

			<div className={`grid gap-2 sm:grid-cols-2 ${isDocumentView ? 'xl:grid-cols-3' : 'xl:max-w-2xl xl:grid-cols-2'}`}>
				<Select value={filters.branch} onValueChange={(value) => onUpdate('branch', value)}>
					<SelectTrigger className="h-9 min-w-0" aria-label="शाखा फिल्टर">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="all">सबै शाखा</SelectItem>
						{branches.map((branch) => <SelectItem key={branch} value={branch}>{branch}</SelectItem>)}
					</SelectContent>
				</Select>
				<Select value={filters.unpaidAge} onValueChange={(value) => onUpdate('unpaidAge', value as UnpaidAge)}>
					<SelectTrigger className="h-9 min-w-0" aria-label={isDocumentView ? 'मान्य अवधि' : 'बक्यौता अवधि'}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{AGE_OPTIONS.map((option) => (
							<SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
						))}
					</SelectContent>
				</Select>
				{isDocumentView ? (
					<Select
						value={filters.statusFilter}
						onValueChange={(value) => onUpdate('statusFilter', value as ComplianceStatusFilter)}
					>
						<SelectTrigger className="h-9 min-w-0" aria-label="म्याद स्थिति">
							<SelectValue placeholder="म्याद स्थिति" />
						</SelectTrigger>
						<SelectContent>
							{STATUS_OPTIONS.map((option) => (
								<SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : null}
			</div>
		</Card>
	);
}
