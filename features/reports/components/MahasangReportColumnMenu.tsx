'use client';

import { ColumnVisibilityMenu } from '@/components/data-tables/ColumnVisibilityMenu';
import {
  DEFAULT_MAHASANG_REPORT_COLUMNS,
  MAHASANG_REPORT_COLUMN_OPTIONS,
  REQUIRED_MAHASANG_REPORT_COLUMNS,
  type MahasangReportColumnId,
} from '@/features/reports/utils/mahasang-report-columns';
import { toNepaliDigits } from '@/utils/numbers';

type MahasangReportColumnMenuProps = {
  visibleColumns: MahasangReportColumnId[];
  onApply: (columns: MahasangReportColumnId[]) => void;
  triggerClassName?: string;
};

export function MahasangReportColumnMenu({ visibleColumns, onApply, triggerClassName }: MahasangReportColumnMenuProps) {
  return (
    <ColumnVisibilityMenu<MahasangReportColumnId>
      options={MAHASANG_REPORT_COLUMN_OPTIONS}
      requiredColumns={REQUIRED_MAHASANG_REPORT_COLUMNS}
      defaultColumns={DEFAULT_MAHASANG_REPORT_COLUMNS}
      selectAllColumns={DEFAULT_MAHASANG_REPORT_COLUMNS}
      visibleColumns={visibleColumns}
      onApply={onApply}
      triggerClassName={triggerClassName}
      formatCount={toNepaliDigits}
    />
  );
}
