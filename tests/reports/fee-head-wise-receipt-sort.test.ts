import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareFeeHeadReceiptNumbers,
  groupFeeHeadReportRowsByDate,
  sortFeeHeadReportRows,
} from '@/features/reports/utils/fee-head-report-sort';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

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
  it('treats dot-separated numeric receipt numbers as sequence integers rather than decimals (including Nepali digits)', () => {
    // 6.99 => 699, 05.599 => 5599, 6.981 => 6981, 6.1000 => 61000
    assert.ok(compareFeeHeadReceiptNumbers('6.99', '6.981', 1) < 0);
    assert.ok(compareFeeHeadReceiptNumbers('05.599', '6.981', 1) < 0);
    assert.ok(compareFeeHeadReceiptNumbers('6.981', '6.1000', 1) < 0);
    assert.equal(compareFeeHeadReceiptNumbers('६.९८१', '6.981', -1), 0);
    assert.ok(compareFeeHeadReceiptNumbers('6.1000', '6.981', -1) < 0);
  });

  it('places prefixed codes after purely numeric receipts and blanks last in both asc and desc', () => {
    const sameDayRows: SampleRow[] = [
      makeRow('p1', '2026-12-10', 'MAIN.28'),
      makeRow('n1', '2026-12-10', '6.99'),
      makeRow('n2', '2026-12-10', '6.981'),
      makeRow('b1', '2026-12-10', ''),
      makeRow('p2', '2026-12-10', 'MAIN.100'),
      makeRow('n3', '2026-12-10', '05.599'),
      makeRow('n4', '2026-12-10', '६.१०००'),
      makeRow('p3', '2026-12-10', 'T02.50'),
    ];

    assert.deepEqual(
      sortFeeHeadReportRows(sameDayRows, 'desc').map((row) => row.receipt.id),
      ['n4', 'n2', 'n3', 'n1', 'p3', 'p2', 'p1', 'b1'],
    );
    assert.deepEqual(
      sortFeeHeadReportRows(sameDayRows, 'asc').map((row) => row.receipt.id),
      ['n1', 'n3', 'n2', 'n4', 'p1', 'p2', 'p3', 'b1'],
    );
  });

  it('keeps multi-day date groups cleanly grouped and sorts receipts within each date group', () => {
    const multiDayRows: SampleRow[] = [
      makeRow('d1-p1', '2026-12-10', 'MAIN.28'),
      makeRow('d2-n1', '2026-12-12', '6.99'),
      makeRow('d1-n2', '2026-12-10', '6.981'),
      makeRow('d2-p2', '2026-12-12', 'T02.50'),
      makeRow('d1-n1', '2026-12-10', '6.99'),
      makeRow('d2-n2', '2026-12-12', '6.1000'),
    ];

    const descSorted = sortFeeHeadReportRows(multiDayRows, 'desc');
    const descGroups = groupFeeHeadReportRowsByDate(descSorted, false);
    assert.deepEqual(
      descGroups.map((group) => ({ date: group.date, ids: group.rows.map((r) => r.receipt.id) })),
      [
        { date: '2026-12-12', ids: ['d2-n2', 'd2-n1', 'd2-p2'] },
        { date: '2026-12-10', ids: ['d1-n2', 'd1-n1', 'd1-p1'] },
      ],
    );

    const ascSorted = sortFeeHeadReportRows(multiDayRows, 'asc');
    const ascGroups = groupFeeHeadReportRowsByDate(ascSorted, false);
    assert.deepEqual(
      ascGroups.map((group) => ({ date: group.date, ids: group.rows.map((r) => r.receipt.id) })),
      [
        { date: '2026-12-10', ids: ['d1-n1', 'd1-n2', 'd1-p1'] },
        { date: '2026-12-12', ids: ['d2-n1', 'd2-n2', 'd2-p2'] },
      ],
    );
  });

  it('defaults to descending order when sortDirection is null and preserves chronologicalFifo option', () => {
    const rows: SampleRow[] = [
      makeRow('r1', '2026-12-10', 'MAIN.100'),
      makeRow('r2', '2026-12-12', 'MAIN.9'),
      makeRow('r3', '2026-12-11', 'MAIN.10'),
      makeRow('r4', '2026-12-12', 'MAIN.१०'),
      makeRow('r5', '2026-12-09', ''),
      makeRow('r6', '2026-12-11', 'MAIN.९'),
    ];

    assert.deepEqual(
      sortFeeHeadReportRows(rows, null).map((row) => row.receipt.id),
      ['r4', 'r2', 'r3', 'r6', 'r1', 'r5'],
    );
    assert.deepEqual(
      sortFeeHeadReportRows(rows, null, { chronologicalFifo: true }).map((row) => row.receipt.id),
      ['r5', 'r1', 'r6', 'r3', 'r2', 'r4'],
    );
  });

  it('wires FeeHeadWiseReportPage to FIFO date-filter sort, manual receipt sort, and date grouping without sort refetches', () => {
    const pageSource = readWorkspaceFile('features', 'reports', 'components', 'FeeHeadWiseReportPage.tsx');
    assert.ok(pageSource.includes("direction: hasDateFilter ? 'asc' : 'desc'"));
    assert.ok(pageSource.includes('groupFeeHeadReportRowsByDate(pageRows, true)'));
    assert.ok(pageSource.includes('manualReceiptSort'));
    assert.equal(pageSource.includes("sortBy: 'receiptNumber'"), false);
  });
});
