'use client';

import { useColumnPreferences } from '@/components/data-tables/useColumnPreferences';
import {
  DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS,
  REQUIRED_VEHICLE_CATEGORY_REPORT_COLUMNS,
  VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS,
  type VehicleCategoryReportColumnId,
} from '@/features/reports/utils/vehicle-category-report-columns';

const PREFERENCE_KEY = 'billing.vehicle-category-report.visible-columns.v1';
const VALID_VEHICLE_CATEGORY_COLUMN_IDS = VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS.map((column) => column.id);

export function useVehicleCategoryReportColumns() {
  return useColumnPreferences<VehicleCategoryReportColumnId>({
    storageKey: PREFERENCE_KEY,
    validIds: VALID_VEHICLE_CATEGORY_COLUMN_IDS,
    defaultColumns: DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS,
    requiredColumns: REQUIRED_VEHICLE_CATEGORY_REPORT_COLUMNS,
  });
}
