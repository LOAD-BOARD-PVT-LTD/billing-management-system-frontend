import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import { ReportSearchBar } from '@/features/reports/components/ReportSearchBar';
import { ReportHighlightText } from '@/features/reports/components/ReportSearchHighlight';
import {
  isExactReportCellMatch,
  matchReportRow,
  normalizeReportSearchText,
  splitHighlightSegments,
} from '@/features/reports/utils/report-search';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import { renderComponentHtml } from '@/tests/helpers/ui-test-utils';

describe('Report search, exact-match detection, and blink highlighting', () => {
  it('normalizes whitespace, casing, and Nepali digits consistently', () => {
    assert.equal(normalizeReportSearchText('  MAIN.१२३  '), 'main.123');
    assert.equal(normalizeReportSearchText(' २०८३ / ०८ / २४ '), '2083 / 08 / 24');
  });

  it('detects exact cell matches across numerals, formatted currency, and BS date separators', () => {
    assert.equal(isExactReportCellMatch('MAIN.367', 'main.३६७'), true);
    assert.equal(isExactReportCellMatch('रु १,५००.००', '1500'), true);
    assert.equal(isExactReportCellMatch('२०८३/०८/२४', '2083-08-24'), true);
    assert.equal(isExactReportCellMatch('MAIN.367', '367'), false);
    assert.equal(isExactReportCellMatch('—', '—'), false);
    assert.equal(isExactReportCellMatch('', ''), false);
  });

  it('distinguishes exact row matches, partial/token matches, and non-matches', () => {
    const fields = ['LB-01.497', 'BA-09-KHA-5557', 'Ram Shrestha', '2083/08/24', '1500'];

    assert.deepEqual(matchReportRow(fields, ''), { matched: true, isExactMatch: false });
    assert.deepEqual(matchReportRow(fields, 'lb-01.४९७'), { matched: true, isExactMatch: true });
    assert.deepEqual(matchReportRow(fields, 'ba-09-kha-5557'), { matched: true, isExactMatch: true });
    assert.deepEqual(matchReportRow(fields, '1500'), { matched: true, isExactMatch: true });
    assert.deepEqual(matchReportRow(fields, 'ram 497'), { matched: true, isExactMatch: false });
    assert.deepEqual(matchReportRow(fields, 'ram 999'), { matched: false, isExactMatch: false });
  });

  it('splits highlight segments while preserving original Devanagari digits for partial matches', () => {
    assert.deepEqual(splitHighlightSegments('LB-01.497', 'lb-01.४९७'), [
      { text: 'LB-01.497', match: 'exact' },
    ]);
    assert.deepEqual(splitHighlightSegments('LB-०१.४९७', '497'), [
      { text: 'LB-०१.', match: 'none' },
      { text: '४९७', match: 'partial' },
    ]);
    assert.deepEqual(splitHighlightSegments('aa bb aa', 'AA'), [
      { text: 'aa', match: 'partial' },
      { text: ' bb ', match: 'none' },
      { text: 'aa', match: 'partial' },
    ]);
  });

  it('renders blinking exact-match <mark>, partial <mark>, and blinking search badge dot', () => {
    const exactHtml = renderComponentHtml(
      createElement(ReportHighlightText, { text: 'LB-01.497', query: 'lb-01.497' }),
    );
    assert.ok(exactHtml.includes('data-match-type="exact"'));
    assert.ok(exactHtml.includes('report-exact-match-blink'));

    const partialHtml = renderComponentHtml(
      createElement(ReportHighlightText, { text: 'LB-०१.४९७', query: '497' }),
    );
    assert.ok(partialHtml.includes('data-match-type="partial"'));
    assert.ok(partialHtml.includes('४९७'));
    assert.equal(partialHtml.includes('report-exact-match-blink'), false);

    const badgeHtml = renderComponentHtml(
      createElement(ReportSearchBar, {
        id: 'test-report-search',
        value: 'LB-01.497',
        onChange: () => {},
        totalCount: 1,
        exactMatchCount: 1,
      }),
    );
    assert.ok(badgeHtml.includes('data-exact-match-badge="true"'));
    assert.ok(badgeHtml.includes('report-exact-dot-blink'));
    assert.ok(badgeHtml.includes('सटीक मिलान: १'));
  });

  it('wires search bar, row blink, and text highlighting across all 5 report pages', () => {
    const incomePage = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportPage.tsx');
    const incomeTable = readWorkspaceFile('features', 'reports', 'components', 'IncomeReportTable.tsx');
    assert.ok(incomePage.includes('ReportSearchBar'));
    assert.ok(incomeTable.includes('ReportHighlightText'));
    assert.ok(incomeTable.includes('report-exact-row-blink'));

    const mahasangPage = readWorkspaceFile('features', 'reports', 'components', 'MahasangReportPage.tsx');
    const reportDataTable = readWorkspaceFile('features', 'reports', 'components', 'ReportDataTable.tsx');
    assert.ok(mahasangPage.includes('ReportHighlightText'));
    assert.ok(reportDataTable.includes('ReportSearchBar'));
    assert.ok(reportDataTable.includes('report-exact-row-blink'));

    const memberTxPage = readWorkspaceFile('features', 'reports', 'components', 'MemberTransactionReportPage.tsx');
    assert.ok(memberTxPage.includes('ReportSearchBar'));
    assert.ok(memberTxPage.includes('ReportHighlightText'));
    assert.ok(memberTxPage.includes('report-exact-row-blink'));

    const feeHeadPage = readWorkspaceFile('features', 'reports', 'components', 'FeeHeadWiseReportPage.tsx');
    assert.ok(feeHeadPage.includes('ReportSearchBar'));
    assert.ok(feeHeadPage.includes('ReportHighlightText'));
    assert.ok(feeHeadPage.includes('report-exact-row-blink'));

    const vehicleCategoryPage = readWorkspaceFile('features', 'reports', 'components', 'VehicleCategoryReportPage.tsx');
    assert.ok(vehicleCategoryPage.includes('ReportSearchBar'));
    assert.ok(vehicleCategoryPage.includes('ReportHighlightText'));
    assert.ok(vehicleCategoryPage.includes('report-exact-row-blink'));
  });
});
