'use client';

import { ColumnVisibilityMenu } from '@/components/data-tables/ColumnVisibilityMenu';
import {
  INCOME_REPORT_COLUMN_OPTIONS,
  REQUIRED_INCOME_REPORT_COLUMNS,
  type IncomeReportColumnId,
} from '@/features/reports/utils/income-report-columns';

type IncomeReportColumnMenuProps = {
  visibleColumns: IncomeReportColumnId[];
  onApply: (columns: IncomeReportColumnId[]) => void;
  triggerClassName?: string;
};

export function IncomeReportColumnMenu({ visibleColumns, onApply, triggerClassName }: IncomeReportColumnMenuProps) {
  return (
    <ColumnVisibilityMenu<IncomeReportColumnId>
      options={INCOME_REPORT_COLUMN_OPTIONS}
      requiredColumns={REQUIRED_INCOME_REPORT_COLUMNS}
      visibleColumns={visibleColumns}
      onApply={onApply}
      triggerClassName={triggerClassName}
    />
  );
}
