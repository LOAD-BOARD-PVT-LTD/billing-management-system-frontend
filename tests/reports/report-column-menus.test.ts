import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_FEE_HEAD_REPORT_COLUMNS,
  FEE_HEAD_REPORT_COLUMN_OPTIONS,
  REQUIRED_FEE_HEAD_REPORT_COLUMNS,
} from '@/features/reports/utils/fee-head-report-columns';
import {
  DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS,
  REQUIRED_VEHICLE_CATEGORY_REPORT_COLUMNS,
  VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS,
} from '@/features/reports/utils/vehicle-category-report-columns';
import {
  createFeeHeadWiseReportTemplate,
  createVehicleCategoryReportTemplate,
} from '@/features/reports/templates/report-templates';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';

const sharedHeader = {
  organizationName: 'नारायणी यातायात व्यवसायी संघ',
  branchName: 'Main Branch',
  officeAddress: 'Main Branch, हेटौंडा -४, पारिजातपथ',
  reportTitle: 'परीक्षण रिपोर्ट',
  reportDateRange: '२०८३/०८/०७',
  reportDateLine: '२०८३/०८/०७',
};

function makeReceipt(): ReceiptRecord {
  return {
    id: '101',
    billingType: 'MEMBERSHIP',
    customerPhone: '9855057608',
    customerPanNumber: '',
    receiptNumber: 'MAIN.101',
    fiscalYear: '2083/84',
    vehicleNumber: 'BA PRA-06-001-KA-0033',
    finalDigits: '0033',
    customerName: 'Test Owner',
    organizationName: 'नारायणी यातायात व्यवसायी संघ',
    billingDate: '2026-11-23',
    paymentDate: '2026-11-23',
    validUntil: '2026-12-22',
    paymentMethod: 'नगद',
    status: 'PAID',
    totalAmount: 2200,
    branchName: 'Main Branch',
    userName: 'admin',
    printedCopyCount: 0,
    bill: {
      id: 'bill-101',
      receiptNumber: 'MAIN.101',
      createdAt: '2026-11-23T06:00:00.000Z',
      content: {
        billingType: 'MEMBERSHIP',
        fiscalYear: '2083/84',
        fiscalYearName: '२०८३/८४',
        billingDate: '2026-11-23',
        billingMonths: 1,
        periodStart: '2026-11-23',
        periodEnd: '2026-12-22',
        paymentMethod: 'नगद',
        note: 'मासिक शुल्क',
        paidAt: '2026-11-23',
        vehicle: {
          id: 'veh-101',
          vehicleNumber: 'BA PRA-06-001-KA-0033',
          vehicleType: 'Bus',
          ownerName: 'Test Owner',
          operatorName: 'Test Operator',
          phone: '9855057608',
          smsPhone: '9855057608',
          address: 'हेटौंडा',
          route: 'हेटौंडा - काठमाडौं',
        },
        branch: {
          id: 'br-1',
          name: 'Main Branch',
          BranchCode: 'MAIN',
          address: 'हेटौंडा -४, पारिजातपथ',
          phone: '',
          contactPerson: '',
        },
        items: [
          {
            feeHeadId: '3',
            title: 'सदस्यता शुल्क',
            billingEntityId: '1',
            billingEntity: 'नारायणी यातायात व्यवसायी संघ',
            ruleId: '5',
            amount: 2200,
          },
        ],
        subtotal: 2200,
        discount: 0,
        total: 2200,
      },
    },
  };
}

describe('report column visibility definitions & template filtering', () => {
  it('defines all requested columns for title-wise (शीर्षक अनुसार) report in expected order', () => {
    assert.deepEqual(
      FEE_HEAD_REPORT_COLUMN_OPTIONS.map((column) => [column.id, column.label]),
      [
        ['receiptNumber', 'रसिद नं.'],
        ['vehicleNumber', 'गाडी नं.'],
        ['finalDigits', 'अन्तिम अंक'],
        ['vehicleType', 'सवारी प्रकार'],
        ['ownerName', 'धनीको नाम'],
        ['feeHeadAmounts', 'शीर्षक अनुसार रकम'],
        ['total', 'जम्मा'],
        ['note', 'कैफियत'],
      ],
    );
    assert.deepEqual(REQUIRED_FEE_HEAD_REPORT_COLUMNS, ['receiptNumber', 'vehicleNumber']);
    assert.equal(DEFAULT_FEE_HEAD_REPORT_COLUMNS.length, 8);
  });

  it('defines all requested columns for vehicle-specific (सवारी वर्गअनुसार) report in expected order', () => {
    assert.deepEqual(
      VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS.map((column) => [column.id, column.label]),
      [
        ['serial', 'सि.नं.'],
        ['vehicleNumber', 'गाडी नं.'],
        ['vehicleType', 'सवारी प्रकार'],
        ['route', 'रुट परमिट'],
        ['routePermitExpiry', 'रुट परमिट म्याद समाप्ति मिति'],
        ['ownerName', 'धनीको नाम'],
        ['ownerPhone', 'धनीको फोन'],
        ['note', 'कैफियत'],
        ['receiptNumber', 'रसिद नं.'],
        ['membershipIncome', 'सदस्यताबाट'],
        ['otherIncome', 'अन्य आम्दानी'],
        ['total', 'जम्मा'],
        ['periodMonths', 'अवधि महिना'],
        ['paymentMethod', 'भुक्तानी तरिका'],
        ['billingDate', 'का. मिति'],
        ['periodStart', 'देखि'],
        ['periodEnd', 'सम्म'],
      ],
    );
    assert.deepEqual(REQUIRED_VEHICLE_CATEGORY_REPORT_COLUMNS, ['vehicleNumber', 'receiptNumber']);
    assert.equal(DEFAULT_VEHICLE_CATEGORY_REPORT_COLUMNS.length, 17);
  });

  it('filters fee-head-wise export template columns according to visibleColumns', () => {
    const feeHeads = [
      { id: '3', fiscalYear: '2083/84', name: 'सदस्यता शुल्क', status: 'ACTIVE' as const },
      { id: '4', fiscalYear: '2083/84', name: 'हिटाकोश शुल्क', status: 'ACTIVE' as const },
    ];
    const receipt = makeReceipt();
    const row = { receipt, rowNumber: 1, amounts: { '3': 2200, '4': 100 }, operatorName: 'Test Operator' };

    const filtered = createFeeHeadWiseReportTemplate({
      header: sharedHeader,
      visibleFeeHeads: feeHeads,
      allFeeHeads: feeHeads,
      visibleColumns: ['receiptNumber', 'vehicleNumber', 'vehicleType', 'total'],
    });
    assert.deepEqual(
      filtered.columns.map((column) => column.id),
      ['serial', 'receiptNumber', 'vehicleNumber', 'vehicleType', 'total'],
    );

    const withAll = createFeeHeadWiseReportTemplate({
      header: sharedHeader,
      visibleFeeHeads: feeHeads,
      allFeeHeads: feeHeads,
    });
    assert.deepEqual(
      withAll.columns.map((column) => column.id),
      ['serial', 'receiptNumber', 'vehicleNumber', 'finalDigits', 'vehicleType', 'owner', 'fh-3', 'fh-4', 'total', 'note'],
    );
    const finalDigitsColumn = withAll.columns.find((column) => column.id === 'finalDigits');
    assert.equal(finalDigitsColumn?.pdfValue(row, 0), '0033');
  });

  it('filters vehicle-category export template columns and formats ownerPhone and routePermitExpiry', () => {
    const template = createVehicleCategoryReportTemplate({
      header: sharedHeader,
      visibleColumns: [
        'serial',
        'vehicleNumber',
        'routePermitExpiry',
        'ownerPhone',
        'receiptNumber',
        'total',
      ],
    });

    assert.deepEqual(
      template.columns.map((column) => column.id),
      ['serial', 'vehicleNumber', 'finalDigits', 'routePermitExpiry', 'ownerPhone', 'receiptNumber', 'total'],
    );
    const withoutFinalDigits = createVehicleCategoryReportTemplate({
      header: sharedHeader,
      visibleColumns: [
        'serial',
        'vehicleNumber',
        'routePermitExpiry',
        'ownerPhone',
        'receiptNumber',
        'total',
      ],
      includeFinalDigits: false,
    });
    assert.deepEqual(
      withoutFinalDigits.columns.map((column) => column.id),
      ['serial', 'vehicleNumber', 'routePermitExpiry', 'ownerPhone', 'receiptNumber', 'total'],
    );
    const sampleRow = {
      vehicleNumber: 'NA-6-KHA-1023',
      finalDigits: '1023',
      vehicleType: 'Bus',
      route: 'हेटौंडा - काठमाडौं',
      routePermitExpiry: '2084-01-01',
      ownerName: 'Raju Thapa',
      ownerPhone: '9855057608',
      operatorName: '',
      note: 'मासिक शुल्क',
      receiptNumber: 'MAIN.101',
      membershipIncome: 2200,
      otherIncome: 0,
      total: 2200,
      periodMonths: 1,
      paymentMethod: 'नगद',
      billingDate: '2026-11-23',
      periodStart: '2026-11-23',
      periodEnd: '2026-12-22',
    };
    const phoneColumn = template.columns.find((column) => column.id === 'ownerPhone');
    const expiryColumn = template.columns.find((column) => column.id === 'routePermitExpiry');
    assert.equal(phoneColumn?.pdfValue(sampleRow, 0), '9855057608');
    assert.equal(expiryColumn?.label, 'रुट परमिट म्याद समाप्ति मिति');
    assert.notEqual(expiryColumn?.pdfValue(sampleRow, 0), '-');
  });
});
