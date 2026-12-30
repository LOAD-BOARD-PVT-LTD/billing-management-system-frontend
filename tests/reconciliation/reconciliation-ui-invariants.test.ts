import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';

import {
  compareVehiclesForReconciliation,
  isOwnerReconciliationDiff,
  OwnerChangeDecision,
  reconcileVehicleLookup,
  VehicleReconciliationView,
} from '@/features/reconciliation';
import { mockApiClient } from '@/tests/helpers/api-mock';
import { createTestBillingVehicle, createTestReceipt } from '@/tests/helpers/fixtures';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Reconciliation UI Layer Invariants', () => {
  let restoreApi: (() => void) | null = null;

  afterEach(() => {
    restoreApi?.();
    restoreApi = null;
  });

  it('never emits a branch diff or शाखा owner label across single-owner and multi-owner vehicles', () => {
    const billingSingle = createTestBillingVehicle({
      branch: 'Lumbini Truck Yatayat Byawasayi Sangh',
      operatorName: 'Ram Bahadur',
      ownerName: 'Ram Bahadur',
      resourceContent: {
        Owners: [
          { Name: 'Ram Bahadur', Phone: '9841234567', SanghBranch: 'Lumbini Truck Yatayat Byawasayi Sangh' },
        ],
      },
    });
    const tqmsSingle = createTestBillingVehicle({
      branch: 'Loadboard sthaniya',
      operatorName: 'Ram Bahadur',
      ownerName: 'Ram Bahadur',
      resourceContent: {
        Owners: [
          { Name: 'Ram Bahadur', Phone: '9841234567', SanghBranch: 'Loadboard sthaniya' },
        ],
      },
    });

    const diffs = compareVehiclesForReconciliation(billingSingle, tqmsSingle);
    assert.equal(diffs.find((diff) => diff.key === 'branch'), undefined);
    assert.equal(diffs.some((diff) => diff.isChanged), false);

    const ownersDiff = diffs.find((diff) => diff.key === 'owners');
    assert.ok(ownersDiff);
    assert.ok(!ownersDiff.billingValue.includes('शाखा'));
    assert.ok(!ownersDiff.tqmsValue.includes('शाखा'));
  });

  it('returns MATCHED directly when only sthaniya changed in TQMS', async () => {
    const mock = mockApiClient({
      get: async () => {
        throw new Error('Unexpected VehicleResource GET');
      },
      post: async <T>(): Promise<T> => ({
        Data: {
          cache_results: [{
            cache_id: '701',
            VehicleId: '701',
            VehicleNumber: 'Ga Pra-35-96-GA-2221',
            VehicleType: 'Bus',
            Owners: [{ Name: 'Ram Bahadur', Phone: '9841234567', SanghBranch: 'Lumbini Sangh' }],
          }],
          tqms_results: [{
            VehicleId: '701',
            VehicleNumber: 'Ga Pra-35-96-GA-2221',
            VehicleType: 'Bus',
            Owners: [{ Name: 'Ram Bahadur', Phone: '9841234567', SanghBranch: 'Loadboard sthaniya' }],
          }],
        },
      } as T),
    });
    restoreApi = mock.restore;

    const baseReceipt = createTestReceipt('701', {
      vehicleNumber: 'Ga Pra-35-96-GA-2221',
      customerName: 'Ram Bahadur',
    });
    const result = await reconcileVehicleLookup('Ga Pra-35-96-GA-2221', {
      receipts: [{
        ...baseReceipt,
        bill: {
          ...baseReceipt.bill,
          content: {
            ...baseReceipt.bill.content,
            vehicle: {
              ...baseReceipt.bill.content.vehicle,
              id: '701',
              vehicleNumber: 'Ga Pra-35-96-GA-2221',
              vehicleType: 'Bus',
              ownerName: 'Ram Bahadur',
            },
          },
        },
      }],
    });

    assert.equal(result.type, 'MATCHED');
    if (result.type === 'MATCHED') {
      assert.equal(result.billingVehicle.branch, 'Loadboard sthaniya');
    }
  });

  it('excludes sthaniya diff even when another vehicle field triggers reconciliation', async () => {
    const mock = mockApiClient({
      post: async <T>(): Promise<T> => ({
        Data: {
          cache_results: [{
            cache_id: '702',
            VehicleId: '702',
            VehicleNumber: 'BA 01 KHA 9999',
            VehicleType: 'Mini Truck',
            Owners: [{ Name: 'Sita Gurung', Phone: '9841000000', SanghBranch: 'Gandaki Sangh' }],
          }],
          tqms_results: [{
            VehicleId: '702',
            VehicleNumber: 'BA 01 KHA 9999',
            VehicleType: 'Heavy Truck',
            Owners: [{ Name: 'Sita Gurung', Phone: '9841000000', SanghBranch: 'Loadboard sthaniya' }],
          }],
        },
      } as T),
    });
    restoreApi = mock.restore;

    const receipt = createTestReceipt('702', { vehicleNumber: 'BA 01 KHA 9999' });
    receipt.bill.content.vehicle.id = '702';
    const result = await reconcileVehicleLookup('BA 01 KHA 9999', {
      receipts: [receipt],
    });
    assert.equal(result.type, 'RECONCILIATION_REQUIRED');
    if (result.type === 'RECONCILIATION_REQUIRED') {
      assert.equal(result.diffs.find((d) => d.key === 'branch'), undefined);
      assert.equal(result.diffs.some((d) => isOwnerReconciliationDiff(d) && d.isChanged), false);
      assert.equal(result.diffs.find((d) => d.key === 'vehicleType')?.isChanged, true);
    }
  });

  it('updates the member immediately without popup when TQMS details changed before any receipt exists', async () => {
    const mock = mockApiClient({
      post: async <T>(): Promise<T> => ({
        Data: {
          cache_results: [{
            cache_id: '1001',
            VehicleId: '1001',
            VehicleNumber: 'Province-5-25-32-JA-1001',
            VehicleType: 'Truck',
            Owners: [{ Name: 'Initial Owner', Phone: '9800000001' }],
          }],
          tqms_results: [{
            VehicleId: '1001',
            VehicleNumber: 'Province-5-25-32-JA-1001',
            VehicleType: 'Tipper',
            Owners: [{ Name: 'Edited Owner', Phone: '9841222222' }],
          }],
        },
      } as T),
      put: async <T>(): Promise<T> => undefined as T,
    });
    restoreApi = mock.restore;

    const result = await reconcileVehicleLookup('Province-5-25-32-JA-1001', { receipts: [] });
    assert.equal(result.type, 'MATCHED');
    if (result.type === 'MATCHED') {
      assert.equal(result.cacheUpdated, true);
      assert.equal(result.billingVehicle.vehicleType, 'Tipper');
      assert.equal(result.billingVehicle.ownerName, 'Edited Owner');
    }
  });

  it('renders VehicleReconciliationView vehicle diff table and OwnerChangeDecision modal when vehicle and owner details differ while excluding branch', () => {
    const billing = createTestBillingVehicle({
      vehicleType: 'Truck',
      ownerName: 'Ram Bahadur',
      operatorName: 'Ram Bahadur',
      phone: '9800000001',
      ownerAddress: 'Hetauda',
      branch: 'Old Branch',
      resourceContent: {
        Owners: [{ Name: 'Ram Bahadur', Phone: '9800000001', Address: 'Hetauda', SanghBranch: 'Old Branch' }],
      },
    });
    const tqms = createTestBillingVehicle({
      vehicleType: 'Tipper',
      ownerName: 'Sita Gurung',
      operatorName: 'Sita Gurung',
      phone: '9841999999',
      ownerAddress: 'Bharatpur',
      branch: 'New Branch',
      resourceContent: {
        Owners: [{ Name: 'Sita Gurung', Phone: '9841999999', Address: 'Bharatpur', SanghBranch: 'New Branch' }],
      },
    });
    const diffs = compareVehiclesForReconciliation(billing, tqms);
    const viewHtml = renderComponentHtml(
      createElement(VehicleReconciliationView, {
        billingVehicle: billing,
        tqmsVehicle: tqms,
        billingResource: { id: '1', resource: {}, innerContent: billing.resourceContent, externalContent: {} },
        diffs,
        receipts: [createTestReceipt('1')],
        isLoadingReceipts: false,
        receiptsError: null,
        isSubmitting: false,
        onCancel: () => {},
        onConfirm: async () => {},
      }),
    );
    assertContainsText(viewHtml, 'Truck');
    assertContainsText(viewHtml, 'Tipper');
    assertContainsText(viewHtml, 'धनीको विवरण परिवर्तन');
    assertContainsText(viewHtml, 'Ram Bahadur');
    assertContainsText(viewHtml, 'Sita Gurung');
    assertExcludesText(viewHtml, 'Old Branch');
    assertExcludesText(viewHtml, 'New Branch');

    const ownerModalHtml = renderComponentHtml(
      createElement(OwnerChangeDecision, {
        billingVehicle: billing,
        tqmsVehicle: tqms,
        value: null,
        onChange: () => {},
        onCancel: () => {},
        onSave: () => {},
      }),
    );
    assertContainsText(ownerModalHtml, 'धनीको विवरण परिवर्तन');
    assertContainsText(ownerModalHtml, 'Ram Bahadur');
    assertContainsText(ownerModalHtml, 'Sita Gurung');
    assertExcludesText(ownerModalHtml, 'Old Branch');
    assertExcludesText(ownerModalHtml, 'New Branch');
  });

  it('guards ReconciliationComparisonTable UI against rendering branch diffs', () => {
    const tableSource = readWorkspaceFile('features', 'reconciliation', 'components', 'ReconciliationComparisonTable.tsx');
    assert.ok(tableSource.includes("diff.key !== 'branch'"));
  });

  it('renders phone, address, and changed field summary inside OwnerChangeDecision without SanghBranch', () => {
    const billing = createTestBillingVehicle({
      ownerName: 'Nisha dasf Dangi',
      phone: '9696969697',
      ownerAddress: 'Karnali Province (P6), Mugu',
      branch: 'Old Secret Branch',
      resourceContent: {
        Owners: [{ OwnerId: 25776, Name: 'Nisha dasf Dangi', Phone: '9696969697', Address: 'Karnali Province (P6), Mugu', SanghBranch: 'Old Secret Branch' }],
      },
    });
    const tqms = createTestBillingVehicle({
      ownerName: 'Sita Gurung',
      phone: '9841000002',
      ownerAddress: 'Kathmandu',
      branch: 'New Secret Branch',
      resourceContent: {
        Owners: [{ OwnerId: 30001, Name: 'Sita Gurung', Phone: '9841000002', Address: 'Kathmandu', SanghBranch: 'New Secret Branch' }],
      },
    });
    const diffs = compareVehiclesForReconciliation(billing, tqms);
    const modalHtml = renderComponentHtml(
      createElement(OwnerChangeDecision, {
        billingVehicle: billing,
        tqmsVehicle: tqms,
        changedOwnerDiffs: diffs.filter((d) => isOwnerReconciliationDiff(d) && d.isChanged),
        value: null,
        onChange: () => {},
        onCancel: () => {},
        onSave: () => {},
      }),
    );
    assertContainsText(modalHtml, '9696969697');
    assertContainsText(modalHtml, '9841000002');
    assertContainsText(modalHtml, 'Karnali Province (P6), Mugu');
    assertContainsText(modalHtml, 'Kathmandu');
    assertContainsText(modalHtml, 'परिवर्तित धनी विवरण');
    assertExcludesText(modalHtml, 'Old Secret Branch');
    assertExcludesText(modalHtml, 'New Secret Branch');
  });

  it('renders GA-45-KA-45 to GA-45-KA-47 comparison without opening OwnerChangeDecision when only vehicleNumber changed', () => {
    const billing = createTestBillingVehicle({
      vehicleNumber: 'GA-45-KA-45',
      ownerName: 'Nisha dasf Dangi',
      phone: '9696969697',
      ownerAddress: 'Karnali Province (P6), Mugu, fdgfdg, gfhfsd',
      resourceContent: {
        Owners: [{ OwnerId: 25776, Name: 'Nisha dasf Dangi', Phone: '9696969697', Address: 'Karnali Province (P6), Mugu, fdgfdg, gfhfsd' }],
      },
    });
    const tqms = createTestBillingVehicle({
      vehicleNumber: 'GA-45-KA-47',
      ownerName: 'Nisha dasf Dangi',
      phone: '9696969697',
      ownerAddress: 'gfhfsd, fdgfdg, Mugu, Karnali',
      resourceContent: {
        Owners: [{ OwnerId: 25776, Name: 'Nisha dasf Dangi', Phone: '9696969697', Address: 'gfhfsd, fdgfdg, Mugu, Karnali' }],
      },
    });
    const diffs = compareVehiclesForReconciliation(billing, tqms);
    const html = renderComponentHtml(
      createElement(VehicleReconciliationView, {
        billingVehicle: billing,
        tqmsVehicle: tqms,
        billingResource: { id: '13828', resource: {}, innerContent: billing.resourceContent, externalContent: {} },
        diffs,
        receipts: [createTestReceipt('587')],
        isLoadingReceipts: false,
        receiptsError: null,
        isSubmitting: false,
        onCancel: () => {},
        onConfirm: async () => {},
      }),
    );
    assertContainsText(html, 'GA-45-KA-45');
    assertContainsText(html, 'GA-45-KA-47');
    assertExcludesText(html, 'धनीको विवरण परिवर्तन');
  });

  it('does not flag owner identity change when owner names and TQMS OwnerId remain unchanged across Nepali digits, whitespace, or array reordering', async () => {
    const { isOwnerIdentityReconciliationDiff } = await import('@/features/reconciliation/utils/reconciliation-helpers');
    const billing = createTestBillingVehicle({
      vehicleNumber: 'State-3-D-HN-9866',
      ownerName: 'Sita Devi',
      operatorName: 'Hari Prasad',
      resourceContent: {
        Owners: [
          { OwnerId: '101', Name: 'Hari Prasad', Phone: '9800000001', Address: 'Hetauda' },
          { OwnerId: '102', Name: 'Sita Devi', Phone: '9800000002', Address: 'Chitwan' },
        ],
      },
    });
    const tqms = createTestBillingVehicle({
      vehicleNumber: 'State-3-D-HN-9866',
      ownerName: 'Sita  Devi',
      operatorName: 'Hari Prasad',
      resourceContent: {
        Owners: [
          { OwnerId: '१०२', Name: 'Sita  Devi', Phone: '9800000002', Address: 'Chitwan' },
          { OwnerId: '१०१', Name: 'Hari Prasad', Phone: '9800000009', Address: 'Bharatpur' },
        ],
      },
    });
    const diffs = compareVehiclesForReconciliation(billing, tqms);
    const hasOwnerIdentityChange = diffs.some((diff) => (
      diff.isChanged && isOwnerIdentityReconciliationDiff(diff, billing, tqms)
    ));
    assert.equal(hasOwnerIdentityChange, false);
  });

  it('renders consistent index-based role labels for 3-owner vehicles in OwnerChangeDecision', () => {
    const billing = createTestBillingVehicle({
      vehicleNumber: 'KO-2-KHA-1123',
      ownerName: 'Owner Two',
      operatorName: 'Operator One',
      resourceContent: {
        Owners: [
          { OwnerId: '1', Name: 'Operator One', Phone: '9800000001' },
          { OwnerId: '2', Name: 'Owner Two', Phone: '9800000002' },
          { OwnerId: '3', Name: 'Owner Three', Phone: '9800000003' },
        ],
      },
    });
    const tqms = createTestBillingVehicle({
      vehicleNumber: 'KO-2-KHA-1123',
      ownerName: 'Owner Two Updated',
      operatorName: 'Operator One',
      resourceContent: {
        Owners: [
          { OwnerId: '1', Name: 'Operator One', Phone: '9800000001' },
          { OwnerId: '2', Name: 'Owner Two Updated', Phone: '9800000002' },
          { OwnerId: '3', Name: 'Owner Three', Phone: '9800000003' },
        ],
      },
    });
    const html = renderComponentHtml(
      createElement(OwnerChangeDecision, {
        billingVehicle: billing,
        tqmsVehicle: tqms,
        value: null,
        onChange: () => {},
        onCancel: () => {},
        onSave: () => {},
      }),
    );
    assertContainsText(html, 'संचालकको नाम: Operator One');
    assertContainsText(html, 'सवारी धनी: Owner Two');
    assertContainsText(html, 'धनी (३): Owner Three');
  });
});
