'use client';

import { ColumnVisibilityMenu } from '@/components/data-tables/ColumnVisibilityMenu';
import {
  MEMBER_COLUMN_OPTIONS,
  REQUIRED_MEMBER_COLUMNS,
  type MemberColumnId,
} from '@/features/members/utils/member-table-columns';

type MemberColumnMenuProps = {
  visibleColumns: MemberColumnId[];
  onApply: (columns: MemberColumnId[]) => void;
};

export function MemberColumnMenu({ visibleColumns, onApply }: MemberColumnMenuProps) {
  return (
    <ColumnVisibilityMenu<MemberColumnId>
      options={MEMBER_COLUMN_OPTIONS}
      requiredColumns={REQUIRED_MEMBER_COLUMNS}
      visibleColumns={visibleColumns}
      onApply={onApply}
      title="कुन स्तम्भ देखाउने?"
    />
  );
}
