import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  extractServerConfiguredFeeHeads,
  normalizeServerFeeHeadRows,
  normalizeServerVehicleCategoryRows,
} from '@/features/reports/utils/server-report-rows';
import { formatFeeHeadWiseRemark } from '@/features/reports/templates/report-templates';

describe('Server report row normalization (/reports/fee-head-wise & /reports/vehicle-category)', () => {
  it('normalizes fee-head-wise server rows, preserves dynamic fee amounts, and uses fallback branch for Kaifiyat', () => {
    const serverPage = {
      rows: [
        {
          receiptId: '566',
          receiptNumber: 'Lal.566',
          billingDate: '2026-12-16',
          vehicleNumber: 'Province-7-76-80-KA-9807',
          currentVehicleNumber: 'Province-7-76-80-KA-9808',
          vehicleType: '22 dimensional',
          customerName: 'jenisha shrestha Owner',
          operatorName: 'Ram Operator',
          phone: '9815000067',
          address: 'Madhesh Province',
          note: '',
          totalAmount: 1921,
          amounts: { '135': 700, '161': 1000 },
        },
        {
          receiptId: '404',
          receiptNumber: 'Lal.404',
          billingDate: '2026-12-10',
          vehicleNumber: '',
          customerName: 'cfcghjkl;',
          note: 'vbnm',
          totalAmount: 887577553,
          amounts: { dxfghjkm: 788788765 },
        },
      ],
      total: 2,
      page: 1,
      pageSize: 20,
      summary: null,
      columns: [],
      raw: {
        configuredFeeHeads: [
          { id: '135', name: 'बिलम्ब बापत', displayOrder: 73 },
          { id: 'dxfghjkm', name: 'dxfghjkm', displayOrder: 10032 },
        ],
        visibleFeeHeads: [
          { id: '161', name: 'विस्थापित सहयोग', displayOrder: 89 },
        ],
      },
    };

    const heads = extractServerConfiguredFeeHeads(serverPage, [], '2083/84');
    assert.deepEqual(heads.map((h) => h.id), ['135', '161', 'dxfghjkm']);

    const rows = normalizeServerFeeHeadRows(serverPage.rows, 'Lalitpur');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].receipt.receiptNumber, 'Lal.566');
    assert.equal(rows[0].receipt.branchName, 'Lalitpur');
    assert.equal(rows[0].branchId, '');
    assert.equal(rows[0].branchName, '');
    assert.deepEqual(rows[0].amounts, { '135': 700, '161': 1000 });
    assert.equal(formatFeeHeadWiseRemark(rows[0].receipt), 'Lalitpur');
    assert.equal(formatFeeHeadWiseRemark(rows[1].receipt), 'Lalitpur - vbnm');
  });

  it('normalizes vehicle-category server rows with route permit, category, and income totals', () => {
    const rows = normalizeServerVehicleCategoryRows([
      {
        receiptId: '566',
        receiptNumber: 'Lal.566',
        vehicleNumber: 'Province-7-76-80-KA-9807',
        category: 'Heavyy',
        vehicleType: '22 dimensional',
        route: 'Hetauda - Kathmandu',
        routePermitExpiry: '2026-12-30',
        ownerName: 'jenisha shrestha Owner',
        operatorName: 'Hari Operator',
        ownerPhone: '9841234567',
        note: 'renew',
        membershipIncome: 1921,
        otherIncome: 0,
        total: 1921,
        periodMonths: 1,
        paymentMethod: 'नगद',
        billingDate: '2026-12-16',
        periodStart: '2026-12-16',
        periodEnd: '2027-01-14',
      },
    ], 'Lalitpur');

    assert.equal(rows.length, 1);
    assert.equal(rows[0].category, 'Heavyy');
    assert.equal(rows[0].vehicleType, '22 dimensional');
    assert.equal(rows[0].route, 'Hetauda - Kathmandu');
    assert.notEqual(rows[0].routePermitExpiry, '—');
    assert.equal(rows[0].operatorName, 'Hari Operator');
    assert.equal(rows[0].ownerName, 'jenisha shrestha Owner');
    assert.equal(rows[0].ownerPhone, '9841234567');
    assert.equal(rows[0].membershipIncome, 1921);
    assert.equal(rows[0].otherIncome, 0);
    assert.equal(rows[0].total, 1921);
    assert.equal(rows[0].receipt.branchName, 'Lalitpur');
    assert.equal(rows[0].receipt.bill.content.billingMonths, 1);
    assert.equal(rows[0].receipt.bill.content.periodEnd, '2027-01-14');
  });
});
