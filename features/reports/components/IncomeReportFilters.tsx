'use client';

import type { ReactNode } from 'react';
import { FilterX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FiscalYearSelect } from '@/components/common/filters/FiscalYearSelect';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  fromReportDateValue,
  REPORT_FILTER_ITEM_CLASS,
  REPORT_FILTER_ROW_CLASS,
  ReportFilterSelect,
  toReportDateValue,
  type ReportFilterOption,
} from '@/features/reports/components/ReportFiltersCard';
import type { IncomeReportFilters as IncomeReportFilterValues } from '@/features/reports/types/income-report';
import { toNepaliDigits } from '@/utils/numbers';

export const INCOME_BILL_TYPE_OPTIONS: readonly ReportFilterOption[] = [
  { value: 'MEMBERSHIP', label: 'सदस्यता बिलिङ' },
  { value: 'GENERAL', label: 'सामान्य बिलिङ' },
];

type IncomeReportFiltersProps = {
  filters: IncomeReportFilterValues;
  fiscalYears: string[];
  branches: string[];
  users: string[];
  feeHeads: ReportFilterOption[];
  isFiltered: boolean;
  showBranchFilter?: boolean;
  showUserFilter?: boolean;
  showFeeHeadFilter?: boolean;
  onUpdate: (key: keyof IncomeReportFilterValues, value: string) => void;
  onClear: () => void;
  onGenerate?: () => void;
  actions?: ReactNode;
};

export function IncomeReportFilters({
  filters,
  fiscalYears,
  branches,
  users,
  feeHeads,
  isFiltered,
  showBranchFilter = true,
  showUserFilter = true,
  showFeeHeadFilter = true,
  onUpdate,
  onClear,
  onGenerate,
  actions,
}: IncomeReportFiltersProps) {
  const fiscalYearOptions = fiscalYears.map((value) => ({ value, label: toNepaliDigits(value) }));

  return (
    <section aria-label="आम्दानी रिपोर्ट फिल्टर" className="rounded-xl border border-border/80 bg-card px-3 py-1.5 shadow-sm sm:px-3.5 sm:py-2">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-sm font-semibold">रिपोर्ट फिल्टर</h2>
          <p className="text-[11px] text-muted-foreground">आवश्यक फिल्टरअनुसार आम्दानी विवरण छान्नुहोस्।</p>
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
          <label className="block text-[11px] font-medium leading-tight text-foreground" htmlFor="income-fiscal-year">वित्तीय वर्ष</label>
          <FiscalYearSelect
            id="income-fiscal-year"
            className="[&>label]:hidden h-8 px-2.5 py-1 text-xs"
            value={filters.fiscalYear}
            onChange={(value) => onUpdate('fiscalYear', value)}
            optionsOverride={fiscalYearOptions}
            includeAllOption
          />
        </div>
        {showBranchFilter ? (
          <ReportFilterSelect id="income-branch" label="शाखा" value={filters.branch} options={branches.map((value) => ({ value, label: value }))} onChange={(value) => onUpdate('branch', value)} />
        ) : null}
        {showUserFilter ? (
          <ReportFilterSelect id="income-user" label="प्रयोगकर्ता" value={filters.user} options={users.map((value) => ({ value, label: value }))} onChange={(value) => onUpdate('user', value)} />
        ) : null}
        <ReportFilterSelect
          id="income-bill-type"
          label="बिलिङ प्रकार"
          value={filters.billType}
          allLabel="सबै बिलिङ"
          options={INCOME_BILL_TYPE_OPTIONS}
          onChange={(value) => onUpdate('billType', value)}
        />
        {showFeeHeadFilter ? (
          <ReportFilterSelect id="income-fee-head" label="आम्दानी शीर्षक" value={filters.feeHead} options={feeHeads} onChange={(value) => onUpdate('feeHead', value)} />
        ) : null}
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor="income-date-from" className="block text-[11px] font-medium leading-tight text-foreground">बाट मिति</label>
          <NepaliDatePicker id="income-date-from" className="h-8 px-2.5 py-1 text-xs" value={toReportDateValue(filters.dateFrom)} onChange={(date) => onUpdate('dateFrom', fromReportDateValue(date))} placeholder="मिति छान्नुहोस्" />
        </div>
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor="income-date-to" className="block text-[11px] font-medium leading-tight text-foreground">सम्म मिति</label>
          <NepaliDatePicker id="income-date-to" className="h-8 px-2.5 py-1 text-xs" value={toReportDateValue(filters.dateTo)} onChange={(date) => onUpdate('dateTo', fromReportDateValue(date))} placeholder="मिति छान्नुहोस्" />
        </div>
        <div className={REPORT_FILTER_ITEM_CLASS}>
          <label htmlFor="income-date-basis" className="block text-[11px] font-medium leading-tight text-foreground">मिति आधार</label>
          <Select value={filters.dateBasis} onValueChange={(value) => onUpdate('dateBasis', value)}>
            <SelectTrigger id="income-date-basis" className="h-8 bg-background px-2.5 py-1 text-xs"><SelectValue /></SelectTrigger>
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
