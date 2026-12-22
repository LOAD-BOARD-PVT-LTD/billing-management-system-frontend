import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  groupFeeHeadReportRowsByDate,
  sortFeeHeadReportRows,
} from '@/features/reports/utils/fee-head-report-sort';

type SampleRow = {
  receipt: {
    id: string;
    billingDate: string;
    receiptNumber: string;
  };
};

function makeRow(id: string, billingDate: string, receiptNumber: string): SampleRow {
  return {
    receipt: { id, billingDate, receiptNumber },
  };
}

describe('FeeHeadWiseReport receipt number sorting', () => {
  const rows: SampleRow[] = [
    makeRow('r1', '2026-12-10', 'MAIN.100'),
    makeRow('r2', '2026-12-12', 'MAIN.9'),
    makeRow('r3', '2026-12-11', 'MAIN.10'),
    makeRow('r4', '2026-12-12', 'MAIN.१०'),
    makeRow('r5', '2026-12-09', ''),
    makeRow('r6', '2026-12-11', 'MAIN.९'),
  ];

  it('sorts ascending by numeric-aware receipt number (handling Nepali numerals and blanks last)', () => {
    const sorted = sortFeeHeadReportRows(rows, 'asc');
    assert.deepEqual(
      sorted.map((row) => row.receipt.id),
      ['r6', 'r2', 'r3', 'r4', 'r1', 'r5'],
    );
  });

  it('sorts descending by numeric-aware receipt number (handling Nepali numerals and blanks last)', () => {
    const sorted = sortFeeHeadReportRows(rows, 'desc');
    assert.deepEqual(
      sorted.map((row) => row.receipt.id),
      ['r1', 'r4', 'r3', 'r2', 'r6', 'r5'],
    );
  });

  it('preserves default date-descending then receipt-number-descending order when sortDirection is null', () => {
    const sorted = sortFeeHeadReportRows(rows, null);
    assert.deepEqual(
      sorted.map((row) => row.receipt.id),
      ['r4', 'r2', 'r3', 'r6', 'r1', 'r5'],
    );
  });

  it('groups contiguous date runs when preserving receipt sort order and merges by date otherwise', () => {
    const sortedAsc = sortFeeHeadReportRows([
      makeRow('a', '2026-12-10', 'MAIN.1'),
      makeRow('b', '2026-12-12', 'MAIN.2'),
      makeRow('c', '2026-12-10', 'MAIN.3'),
    ], 'asc');

    const preservedGroups = groupFeeHeadReportRowsByDate(sortedAsc, true);
    assert.deepEqual(
      preservedGroups.map((group) => ({ date: group.date, ids: group.rows.map((r) => r.receipt.id) })),
      [
        { date: '2026-12-10', ids: ['a'] },
        { date: '2026-12-12', ids: ['b'] },
        { date: '2026-12-10', ids: ['c'] },
      ],
    );

    const mergedGroups = groupFeeHeadReportRowsByDate(sortedAsc, false);
    assert.deepEqual(
      mergedGroups.map((group) => ({ date: group.date, ids: group.rows.map((r) => r.receipt.id) })),
      [
        { date: '2026-12-10', ids: ['a', 'c'] },
        { date: '2026-12-12', ids: ['b'] },
      ],
    );
  });
});
