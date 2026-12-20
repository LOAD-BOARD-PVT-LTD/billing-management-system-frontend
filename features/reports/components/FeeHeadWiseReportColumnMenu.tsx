'use client';

import { ColumnVisibilityMenu } from '@/components/data-tables/ColumnVisibilityMenu';
import {
  DEFAULT_FEE_HEAD_REPORT_COLUMNS,
  FEE_HEAD_REPORT_COLUMN_OPTIONS,
  REQUIRED_FEE_HEAD_REPORT_COLUMNS,
  type FeeHeadReportColumnId,
} from '@/features/reports/utils/fee-head-report-columns';
import { toNepaliDigits } from '@/utils/numbers';

type FeeHeadWiseReportColumnMenuProps = {
  visibleColumns: FeeHeadReportColumnId[];
  onApply: (columns: FeeHeadReportColumnId[]) => void;
  triggerClassName?: string;
};

export function FeeHeadWiseReportColumnMenu({
  visibleColumns,
  onApply,
  triggerClassName,
}: FeeHeadWiseReportColumnMenuProps) {
  return (
    <ColumnVisibilityMenu<FeeHeadReportColumnId>
      options={FEE_HEAD_REPORT_COLUMN_OPTIONS}
      requiredColumns={REQUIRED_FEE_HEAD_REPORT_COLUMNS}
      defaultColumns={DEFAULT_FEE_HEAD_REPORT_COLUMNS}
      selectAllColumns={DEFAULT_FEE_HEAD_REPORT_COLUMNS}
      visibleColumns={visibleColumns}
      onApply={onApply}
      triggerClassName={triggerClassName}
      formatCount={toNepaliDigits}
    />
  );
}
