'use client';

import { useColumnPreferences } from '@/components/data-tables/useColumnPreferences';
import {
  DEFAULT_RECEIPT_COLUMNS,
  RECEIPT_COLUMN_OPTIONS,
  REQUIRED_RECEIPT_COLUMNS,
  type ReceiptColumnId,
} from '@/features/receipts/utils/receipt-table-columns';

const PREFERENCE_KEY = 'billing.receipts.visible-columns.v1';
const VALID_RECEIPT_COLUMN_IDS = RECEIPT_COLUMN_OPTIONS.map((column) => column.id);

export function useReceiptColumns() {
  return useColumnPreferences<ReceiptColumnId>({
    storageKey: PREFERENCE_KEY,
    validIds: VALID_RECEIPT_COLUMN_IDS,
    defaultColumns: DEFAULT_RECEIPT_COLUMNS,
    requiredColumns: REQUIRED_RECEIPT_COLUMNS,
  });
}
