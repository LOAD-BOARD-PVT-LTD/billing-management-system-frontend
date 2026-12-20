import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { ReportExportActions } from '@/features/reports/components/ReportExportActions';
import { ReportPageShell } from '@/features/reports/components/ReportPageShell';
import { resolveReportHeaderBranch } from '@/features/reports/utils/report-header';
import { formatVehicleNumberWithFinalDigits } from '@/features/reports/utils/report-format';
import { formatReportOfficeAddress } from '@/features/reports/hooks/use-report-header-details';
import { assertContainsText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

describe('Billing report export details', () => {
  it('uses the active or explicitly filtered branch in report headers', () => {
    const activeBranch: BranchRecord = {
      id: '1',
      name: 'Main Branch',
      code: 'MAIN',
      address: 'Hetauda',
      phone: '',
      contactPerson: '',
      billingEntityIds: [],
      allowManualReceiptAmountOverride: false,
      status: 'ACTIVE',
    };
    const otherBranch = { ...activeBranch, id: '2', name: 'Pokhara Branch' };
    const branches = [activeBranch, otherBranch];

    assert.deepEqual(
      resolveReportHeaderBranch({ branches, activeBranch, branchId: '2' }),
      { branch: activeBranch, branchName: 'Main Branch' },
    );
    assert.deepEqual(
      resolveReportHeaderBranch({
        branches,
        activeBranch,
        branchNameOverride: 'Loadboard sthaniya',
      }),
      { branch: activeBranch, branchName: 'Main Branch' },
    );
    assert.deepEqual(
      resolveReportHeaderBranch({ branches, activeBranch, branchNameOverride: 'Pokhara Branch' }),
      { branch: otherBranch, branchName: 'Pokhara Branch' },
    );
  });

  it('uses the branch address without duplicating tenant labels in the office line', () => {
    const branch: BranchRecord = {
      id: '1',
      name: 'Main Branch',
      code: 'MAIN',
      address: '',
      phone: '',
      contactPerson: '',
      billingEntityIds: [],
      allowManualReceiptAmountOverride: false,
      status: 'ACTIVE',
    };

    assert.equal(
      formatReportOfficeAddress(branch, 'Loadboard sthaniya, हेटौंडा -४, पारिजातपथ', 'Loadboard sthaniya'),
      'Main Branch, हेटौंडा -४, पारिजातपथ',
    );
    assert.equal(
      formatReportOfficeAddress({ ...branch, address: 'हेटौंडा -४, पारिजातपथ' }),
      'Main Branch, हेटौंडा -४, पारिजातपथ',
    );
  });

  it('formats the Excel-only vehicle suffix in English and retains leading zeroes', () => {
    assert.equal(
      formatVehicleNumberWithFinalDigits('State-2-H1-OO-4545', '४५४५'),
      'State-2-H1-OO       antim anka: 4545',
    );
    assert.equal(
      formatVehicleNumberWithFinalDigits('BA-1-KHA-0045', '००४५'),
      'BA-1-KHA       antim anka: 0045',
    );
  });

  it('keeps ReportPageShell header vertically stacked without bottom export bar', () => {
    const html = renderComponentHtml(
      createElement(ReportPageShell, {
        badgeLabel: 'आम्दानी प्रतिवेदन',
        title: 'आम्दानी रिपोर्ट',
        description: 'छानिएको अवधिको रसिद-आधारित आम्दानी तथा सङ्कलन विवरण हेर्नुहोस्।',
        details: {
          organizationName: 'नारायणी यातायात व्यवसायी संघ',
          branchName: 'मुख्य कार्यालय हेटौंडा',
          officeAddress: 'मुख्य कार्यालय हेटौंडा, हेटौंडा-४, मकवानपुर',
          reportTitle: 'दैनिक आम्दानी',
          reportDateRange: '२०८३/०८/०५ - २०८३/०८/०५',
          reportDateLine: '२०८३/०८/०५ देखि २०८३/०८/०५ सम्म',
        },
        includeHeaderDetails: true,
        onIncludeHeaderDetailsChange: () => {},
      }),
    );

    for (const text of [
      'आम्दानी प्रतिवेदन',
      'आम्दानी रिपोर्ट',
      'छानिएको अवधिको रसिद-आधारित आम्दानी तथा सङ्कलन विवरण हेर्नुहोस्।',
      'नारायणी यातायात व्यवसायी संघ',
      'प्रयोग भइरहेको शाखा: मुख्य कार्यालय हेटौंडा',
      'कार्यालय: मुख्य कार्यालय हेटौंडा, हेटौंडा-४, मकवानपुर',
      'दैनिक आम्दानी (२०८३/०८/०५ - २०८३/०८/०५)',
      'मिति: २०८३/०८/०५ देखि २०८३/०८/०५ सम्म',
      'रिपोर्ट बनाउने विवरण छान्नुहोस्',
    ]) {
      assertContainsText(html, text);
    }

    assert.ok(html.includes('p-5 shadow-sm sm:p-6'));
    assert.ok(html.includes('text-sm leading-6 xl:max-w-xl'));
    assert.equal(html.includes('border-t border-sky-100'), false);
    assert.equal(html.includes('Excel मा निर्यात'), false);
    assert.equal(html.includes('PDF मा निर्यात'), false);
  });

  it('renders compact ReportExportActions buttons for report filter bars', () => {
    const html = renderComponentHtml(
      createElement(ReportExportActions, {
        onRefresh: () => {},
        onExportCsv: () => {},
        onExportPdf: () => {},
        exportDisabled: false,
      }),
    );

    assertContainsText(html, 'aria-label="ताजा गर्नुहोस्"');
    assertContainsText(html, 'aria-label="Excel मा निर्यात"');
    assertContainsText(html, 'aria-label="PDF मा निर्यात"');
    assertContainsText(html, 'Excel');
    assertContainsText(html, 'PDF');
    assert.ok(html.includes('h-7'));
  });
});
