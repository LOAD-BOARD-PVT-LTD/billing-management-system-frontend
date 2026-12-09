'use client';

import { FilterX } from 'lucide-react';

import { FiscalYearSelect } from '@/components/common/filters/FiscalYearSelect';
import { Button } from '@/components/ui/button';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { MahasangVehicleTypeGroup } from '@/features/settings/api/mahasang-report-settings.api';
import type { IncomeReportDateBasis, IncomeReportFilters } from '@/features/reports/types/income-report';
import { VehicleTypeMultiSelect } from '@/features/reports/components/VehicleTypeMultiSelect';
import { toNepaliDigits } from '@/utils/numbers';

export type ReportFilterOption = { value: string; label: string };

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
}: {
  id: string;
  label: string;
  value: string;
  allLabel?: string;
  options: readonly ReportFilterOption[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium leading-snug text-foreground">{label}</label>
      <Select value={value || 'all'} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-9 bg-background px-2.5 py-1.5 text-xs"><SelectValue /></SelectTrigger>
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
}

export function ReportFiltersCard({
  title = 'रिपोर्ट फिल्टर',
  description = 'शाखा र मितिअनुसार आम्दानी विवरण छान्नुहोस्।',
  ariaLabel = 'रिपोर्ट फिल्टर',
  idPrefix,
  filters,
  fiscalYears,
  branches,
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
}: ReportFiltersCardProps) {
  const fiscalYearOptions = fiscalYears.map((value) => ({ value, label: toNepaliDigits(value) }));
  const showVehicleTypeMultiSelect = Array.isArray(vehicleTypes);
  const showUsersSelect = Array.isArray(users) && !showVehicleTypeMultiSelect;
  const hasFourthField = showVehicleTypeMultiSelect || showUsersSelect;

  return (
    <section aria-label={ariaLabel} className="rounded-xl border border-border/80 bg-card p-3 shadow-sm sm:p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-[11px] text-muted-foreground">{description}</p>
        </div>
        <div className="flex items-center gap-1.5">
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
        </div>
      </div>

      <div className={`grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 md:grid-cols-4 ${hasFourthField || showBranchFilter ? 'lg:grid-cols-7' : 'lg:grid-cols-6'}`}>
        <div className="min-w-0 space-y-1.5">
          <label className="block text-xs font-medium leading-snug text-foreground" htmlFor={`${idPrefix}-fiscal-year`}>वित्तीय वर्ष</label>
          <FiscalYearSelect
            id={`${idPrefix}-fiscal-year`}
            className="[&>label]:hidden h-9 px-2.5 py-1.5 text-xs"
            value={filters.fiscalYear}
            onChange={(value) => onUpdate('fiscalYear', value)}
            optionsOverride={fiscalYearOptions}
            includeAllOption
          />
        </div>

        {showBranchFilter ? (
          <ReportFilterSelect
            id={`${idPrefix}-branch`}
            label="शाखा"
            value={filters.branch}
            allLabel="सबै शाखा"
            options={branches.map((value) => ({ value, label: value }))}
            onChange={(value) => onUpdate('branch', value)}
          />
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

        <div className="min-w-0 space-y-1.5">
          <label htmlFor={`${idPrefix}-date-from`} className="block text-xs font-medium leading-snug text-foreground">बाट मिति</label>
          <NepaliDatePicker
            id={`${idPrefix}-date-from`}
            className="h-9 px-2.5 py-1.5 text-xs"
            value={toReportDateValue(filters.dateFrom)}
            onChange={(date) => onUpdate('dateFrom', fromReportDateValue(date))}
            placeholder="मिति छान्नुहोस्"
          />
        </div>

        <div className="min-w-0 space-y-1.5">
          <label htmlFor={`${idPrefix}-date-to`} className="block text-xs font-medium leading-snug text-foreground">सम्म मिति</label>
          <NepaliDatePicker
            id={`${idPrefix}-date-to`}
            className="h-9 px-2.5 py-1.5 text-xs"
            value={toReportDateValue(filters.dateTo)}
            onChange={(date) => onUpdate('dateTo', fromReportDateValue(date))}
            placeholder="मिति छान्नुहोस्"
          />
        </div>

        <div className="min-w-0 space-y-1.5">
          <label htmlFor={`${idPrefix}-date-basis`} className="block text-xs font-medium leading-snug text-foreground">मिति आधार</label>
          <Select value={filters.dateBasis} onValueChange={(value) => onUpdate('dateBasis', value)}>
            <SelectTrigger
              id={`${idPrefix}-date-basis`}
              title="भुक्तानी मिति वा मान्य अवधि अनुसार रिपोर्ट छान्नुहोस्।"
              className="h-9 bg-background px-2.5 py-1.5 text-xs"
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
