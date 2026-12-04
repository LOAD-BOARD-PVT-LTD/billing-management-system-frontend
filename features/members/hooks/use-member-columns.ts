'use client';

import { useColumnPreferences } from '@/components/data-tables/useColumnPreferences';
import {
  DEFAULT_MEMBER_COLUMNS,
  MEMBER_COLUMN_OPTIONS,
  REQUIRED_MEMBER_COLUMNS,
  type MemberColumnId,
} from '@/features/members/utils/member-table-columns';

const PREFERENCE_KEY = 'billing.members.visible-columns.v3';
const VALID_MEMBER_COLUMN_IDS = MEMBER_COLUMN_OPTIONS.map((column) => column.id);

export function useMemberColumns() {
  const { visibleColumns, applyColumns } = useColumnPreferences<MemberColumnId>({
    storageKey: PREFERENCE_KEY,
    validIds: VALID_MEMBER_COLUMN_IDS,
    defaultColumns: DEFAULT_MEMBER_COLUMNS,
    requiredColumns: REQUIRED_MEMBER_COLUMNS,
  });

  return { visibleColumns, applyColumns };
}
