'use client';

import { useColumnPreferences } from '@/components/data-tables/useColumnPreferences';
import {
  DEFAULT_MAHASANG_REPORT_COLUMNS,
  MAHASANG_REPORT_COLUMN_OPTIONS,
  REQUIRED_MAHASANG_REPORT_COLUMNS,
  type MahasangReportColumnId,
} from '@/features/reports/utils/mahasang-report-columns';

const PREFERENCE_KEY = 'billing.mahasang-report.visible-columns.v1';
const VALID_MAHASANG_COLUMN_IDS = MAHASANG_REPORT_COLUMN_OPTIONS.map((column) => column.id);

export function useMahasangReportColumns() {
  return useColumnPreferences<MahasangReportColumnId>({
    storageKey: PREFERENCE_KEY,
    validIds: VALID_MAHASANG_COLUMN_IDS,
    defaultColumns: DEFAULT_MAHASANG_REPORT_COLUMNS,
    requiredColumns: REQUIRED_MAHASANG_REPORT_COLUMNS,
  });
}
