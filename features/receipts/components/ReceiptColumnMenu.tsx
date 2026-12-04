'use client';

import { ColumnVisibilityMenu } from '@/components/data-tables/ColumnVisibilityMenu';
import {
  RECEIPT_COLUMN_OPTIONS,
  REQUIRED_RECEIPT_COLUMNS,
  type ReceiptColumnId,
} from '@/features/receipts/utils/receipt-table-columns';

interface ReceiptColumnMenuProps {
  visibleColumns: ReceiptColumnId[];
  onApply: (columns: ReceiptColumnId[]) => void;
}

export function ReceiptColumnMenu({ visibleColumns, onApply }: ReceiptColumnMenuProps) {
  return (
    <ColumnVisibilityMenu<ReceiptColumnId>
      options={RECEIPT_COLUMN_OPTIONS}
      requiredColumns={REQUIRED_RECEIPT_COLUMNS}
      visibleColumns={visibleColumns}
      onApply={onApply}
      triggerLabel="Columns"
    />
  );
}
