'use client';

import { ColumnVisibilityMenu } from '@/components/data-tables/ColumnVisibilityMenu';
import {
  DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS,
  REQUIRED_VEHICLE_CATEGORY_REPORT_COLUMNS,
  VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS,
  type VehicleCategoryReportColumnId,
} from '@/features/reports/utils/vehicle-category-report-columns';
import { toNepaliDigits } from '@/utils/numbers';

type VehicleCategoryReportColumnMenuProps = {
  visibleColumns: VehicleCategoryReportColumnId[];
  onApply: (columns: VehicleCategoryReportColumnId[]) => void;
  triggerClassName?: string;
};

export function VehicleCategoryReportColumnMenu({
  visibleColumns,
  onApply,
  triggerClassName,
}: VehicleCategoryReportColumnMenuProps) {
  return (
    <ColumnVisibilityMenu<VehicleCategoryReportColumnId>
      options={VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS}
      requiredColumns={REQUIRED_VEHICLE_CATEGORY_REPORT_COLUMNS}
      defaultColumns={DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS}
      selectAllColumns={DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS}
      visibleColumns={visibleColumns}
      onApply={onApply}
      triggerClassName={triggerClassName}
      formatCount={toNepaliDigits}
    />
  );
}
