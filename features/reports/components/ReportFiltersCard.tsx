'use client';

import type { ReactNode } from 'react';
import { FilterX } from 'lucide-react';

import { FiscalYearSelect } from '@/components/common/filters/FiscalYearSelect';
import { Button } from '@/components/ui/button';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { MahasangVehicleTypeGroup } from '@/features/settings/api/mahasang-report-settings.api';
import type { IncomeReportDateBasis, IncomeReportFilters } from '@/features/reports/types/income-report';
import { BranchMultiSelect } from '@/features/reports/components/BranchMultiSelect';
import { VehicleTypeMultiSelect } from '@/features/reports/components/VehicleTypeMultiSelect';
import { cn } from '@/utils/cn';
import { toNepaliDigits } from '@/utils/numbers';

export type ReportFilterOption = { value: string; label: string };

export const REPORT_FILTER_ROW_CLASS = 'flex flex-wrap items-end gap-2.5';
export const REPORT_FILTER_ITEM_CLASS = 'min-w-0 flex-1 basis-full sm:basis-[180px] md:basis-[140px] xl:basis-[125px] space-y-0.5';

export function toReportDateValue(value: string): Date | undefined {
  if (!value) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function fromReportDateValue(date: Date | undefined): string {
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function ReportFilterSelect({
  id,
  label,
  value,
  allLabel = 'सबै',
  options,
  onChange,
  className,
}: {
  id: string;
  label: string;
  value: string;
  allLabel?: string;
  options: readonly ReportFilterOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className={cn(REPORT_FILTER_ITEM_CLASS, className)}>
      <label htmlFor={id} className="block text-[11px] font-medium leading-tight text-foreground">{label}</label>
      <Select value={value || 'all'} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-8 bg-background px-2.5 py-1 text-xs"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export interface ReportFiltersCardProps {
  title?: string;
  description?: string;
  ariaLabel?: string;
  idPrefix: string;
  filters: IncomeReportFilters;
  fiscalYears: readonly string[];
  branches: readonly string[];
  selectedBranches?: readonly string[];
  onBranchesChange?: (next: string[]) => void;
  feeHeads: readonly ReportFilterOption[];
  users?: readonly string[];
  vehicleTypes?: readonly string[];
  selectedVehicleTypes?: readonly string[];
  vehicleTypeGroups?: readonly MahasangVehicleTypeGroup[];
  defaultVehicleTypes?: readonly string[];
  showBranchFilter?: boolean;
  onVehicleTypesChange?: (next: string[]) => void;
  isFiltered: boolean;
  onUpdate: (key: keyof IncomeReportFilters, value: string | IncomeReportDateBasis) => void;
  onClear: () => void;
  onGenerate?: () => void;
  actions?: ReactNode;
}

export function ReportFiltersCard({
  title = 'रिपोर्ट फिल्टर',
  description = 'शाखा र मितिअनुसार आम्दानी विवरण छान्नुहोस्।',
  ariaLabel = 'रिपोर्ट फिल्टर',
  idPrefix,
  filters,
  fiscalYears,
  branches,
  selectedBranches = [],
  onBranchesChange,
  feeHeads,
  users,
  vehicleTypes,
  selectedVehicleTypes = [],
  vehicleTypeGroups = [],
  defaultVehicleTypes = [],
  showBranchFilter = true,
  onVehicleTypesChange,
  isFiltered,
  onUpdate,
  onClear,
  onGenerate,
  actions,
}: ReportFiltersCardProps) {
  const fiscalYearOptions = fiscalYears.map((value) => ({ value, label: toNepaliDigits(value) }));
  const showVehicleTypeMultiSelect = Array.isArray(vehicleTypes);
  const showUsersSelect = Array.isArray(users) && !showVehicleTypeMultiSelect;

  return (
    <section aria-label={ariaLabel} className="rounded-xl border border-border/80 bg-card px-3 py-1.5 shadow-sm sm:px-3.5 sm:py-2">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-[11px] text-muted-foreground">{description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isFiltered ? (
            <Button type="button" size="sm" variant="ghost" onClick={onClear} className="h-7 gap-1 px-2 text-xs text-muted-foreground">
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" /> फिल्टर हटाउनुहोस्
            </Button>
          ) : null}
          {onGenerate ? (
            <Button type="button" size="sm" onClick={onGenerate} className="h-7 gap-1.5 px-2.5 text-xs">
              रिपोर्ट तयार गर्नुहोस्
            </Button>
          ) : null}
          {actions}
        </div>
      </div>

      <div className={REPORT_FILTER_ROW_CLASS}>
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label className="block text-[11px] font-medium leading-tight text-foreground" htmlFor={`${idPrefix}-fiscal-year`}>वित्तीय वर्ष</label>
          <FiscalYearSelect
            id={`${idPrefix}-fiscal-year`}
            className="[&>label]:hidden h-8 px-2.5 py-1 text-xs"
            value={filters.fiscalYear}
            onChange={(value) => onUpdate('fiscalYear', value)}
            optionsOverride={fiscalYearOptions}
            includeAllOption
          />
        </div>

        {showBranchFilter ? (
          onBranchesChange ? (
            <BranchMultiSelect
              id={`${idPrefix}-branch`}
              label="शाखा"
              options={branches}
              selected={selectedBranches}
              onChange={onBranchesChange}
              className={REPORT_FILTER_ITEM_CLASS}
              compact
            />
          ) : (
            <ReportFilterSelect
              id={`${idPrefix}-branch`}
              label="शाखा"
              value={filters.branch}
              allLabel="सबै शाखा"
              options={branches.map((value) => ({ value, label: value }))}
              onChange={(value) => onUpdate('branch', value)}
            />
          )
        ) : null}

        <ReportFilterSelect
          id={`${idPrefix}-fee-head`}
          label="आम्दानी शीर्षक"
          value={filters.feeHead}
          allLabel="सबै शीर्षक"
          options={feeHeads}
          onChange={(value) => onUpdate('feeHead', value)}
        />

        {showVehicleTypeMultiSelect ? (
          <VehicleTypeMultiSelect
            id={`${idPrefix}-vehicle-type`}
            options={vehicleTypes}
            selected={selectedVehicleTypes}
            onChange={(next) => onVehicleTypesChange?.(next)}
            groups={vehicleTypeGroups}
            defaultVehicleTypes={defaultVehicleTypes}
            className={REPORT_FILTER_ITEM_CLASS}
            compact
          />
        ) : showUsersSelect ? (
          <ReportFilterSelect
            id={`${idPrefix}-user`}
            label="प्रयोगकर्ता"
            value={filters.user}
            allLabel="सबै प्रयोगकर्ता"
            options={users.map((value) => ({ value, label: value }))}
            onChange={(value) => onUpdate('user', value)}
          />
        ) : null}

        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor={`${idPrefix}-date-from`} className="block text-[11px] font-medium leading-tight text-foreground">बाट मिति</label>
          <NepaliDatePicker
            id={`${idPrefix}-date-from`}
            className="h-8 px-2.5 py-1 text-xs"
            value={toReportDateValue(filters.dateFrom)}
            onChange={(date) => onUpdate('dateFrom', fromReportDateValue(date))}
            placeholder="मिति छान्नुहोस्"
          />
        </div>

        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor={`${idPrefix}-date-to`} className="block text-[11px] font-medium leading-tight text-foreground">सम्म मिति</label>
          <NepaliDatePicker
            id={`${idPrefix}-date-to`}
            className="h-8 px-2.5 py-1 text-xs"
            value={toReportDateValue(filters.dateTo)}
            onChange={(date) => onUpdate('dateTo', fromReportDateValue(date))}
            placeholder="मिति छान्नुहोस्"
          />
        </div>

        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor={`${idPrefix}-date-basis`} className="block text-[11px] font-medium leading-tight text-foreground">मिति आधार</label>
          <Select value={filters.dateBasis} onValueChange={(value) => onUpdate('dateBasis', value)}>
            <SelectTrigger
              id={`${idPrefix}-date-basis`}
              title="भुक्तानी मिति वा मान्य अवधि अनुसार रिपोर्ट छान्नुहोस्।"
              className="h-8 bg-background px-2.5 py-1 text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="paymentDate">भुक्तानी मिति</SelectItem>
              <SelectItem value="billingDate">मान्य अवधि</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </section>
  );
}
