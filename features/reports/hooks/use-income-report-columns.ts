'use client';

import { useColumnPreferences } from '@/components/data-tables/useColumnPreferences';
import {
  DEFAULT_INCOME_REPORT_COLUMNS,
  INCOME_REPORT_COLUMN_OPTIONS,
  REQUIRED_INCOME_REPORT_COLUMNS,
  type IncomeReportColumnId,
} from '@/features/reports/utils/income-report-columns';

const PREFERENCE_KEY = 'billing.income-report.visible-columns.v3';
const VALID_INCOME_COLUMN_IDS = INCOME_REPORT_COLUMN_OPTIONS.map((column) => column.id);

export function useIncomeReportColumns() {
  return useColumnPreferences<IncomeReportColumnId>({
    storageKey: PREFERENCE_KEY,
    validIds: VALID_INCOME_COLUMN_IDS,
    defaultColumns: DEFAULT_INCOME_REPORT_COLUMNS,
    requiredColumns: REQUIRED_INCOME_REPORT_COLUMNS,
  });
}
