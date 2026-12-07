import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { resolveReportHeaderBranch } from '@/features/reports/utils/report-header';
import { formatVehicleNumberWithFinalDigits } from '@/features/reports/utils/report-format';
import { formatReportOfficeAddress } from '@/features/reports/hooks/use-report-header-details';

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
});
