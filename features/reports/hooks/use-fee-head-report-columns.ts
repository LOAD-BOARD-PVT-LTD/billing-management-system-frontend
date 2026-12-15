'use client';

import { useColumnPreferences } from '@/components/data-tables/useColumnPreferences';
import {
  DEFAULT_FEE_HEAD_REPORT_COLUMNS,
  FEE_HEAD_REPORT_COLUMN_OPTIONS,
  REQUIRED_FEE_HEAD_REPORT_COLUMNS,
  type FeeHeadReportColumnId,
} from '@/features/reports/utils/fee-head-report-columns';

const PREFERENCE_KEY = 'billing.fee-head-report.visible-columns.v1';
const VALID_FEE_HEAD_COLUMN_IDS = FEE_HEAD_REPORT_COLUMN_OPTIONS.map((column) => column.id);

export function useFeeHeadWiseReportColumns() {
  return useColumnPreferences<FeeHeadReportColumnId>({
    storageKey: PREFERENCE_KEY,
    validIds: VALID_FEE_HEAD_COLUMN_IDS,
    defaultColumns: DEFAULT_FEE_HEAD_REPORT_COLUMNS,
    requiredColumns: REQUIRED_FEE_HEAD_REPORT_COLUMNS,
  });
}
