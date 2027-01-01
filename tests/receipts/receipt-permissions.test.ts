import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';

import { AuthProvider } from '@/contexts/auth-context';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type { VehicleResourceDocument } from '@/features/billing/api/vehicle-resource.api';
import { normalizePermissionsResponse } from '@/features/permissions';
import { ReceiptActions } from '@/features/receipts/components/ReceiptActions';
import { ReceiptRepairView } from '@/features/receipts/components/ReceiptRepairView';
import {
  canMutateReceiptInBranch,
  canViewReceiptByScope,
  isReceiptCreatedByUser,
  resolveLockedReceiptBranchName,
  resolveReceiptActionPermissions,
} from '@/features/receipts/utils/receipt-permissions';
import { VehicleReconciliationView } from '@/features/reconciliation';
import { createQueryClient } from '@/lib/query/query-client';
import { createTestBillingVehicle, createTestReceipt } from '@/tests/helpers/fixtures';
import { assertContainsText, assertExcludesText, renderComponentHtml } from '@/tests/helpers/ui-test-utils';

const BRANCHES: BranchRecord[] = [
  {
    id: '2',
    code: '05',
    name: 'Kathmandu',
    status: 'ACTIVE',
    address: '',
    phone: '',
    contactPerson: '',
    billingEntityIds: [],
    allowManualReceiptAmountOverride: true,
  },
  {
    id: '6',
    code: 'Lal',
    name: 'Lalitpur',
    status: 'ACTIVE',
    address: '',
    phone: '',
    contactPerson: '',
    billingEntityIds: ['1'],
    allowManualReceiptAmountOverride: true,
  },
];

function makeBranchReceipt(id: string, branchId: string, branchName: string, branchCode: string) {
  const receipt = createTestReceipt(id, { branchName });
  receipt.bill.content.branch = {
    id: branchId,
    name: branchName,
    BranchCode: branchCode,
    address: '',
    phone: '',
    contactPerson: '',
  };
  return receipt;
}

describe('Receipt branch scope and admin-configured User action permissions', () => {
  const lalitpurUser = {
    id: '25',
    name: 'Lalitpur User',
    email: 'lalitpur@narayanisangh.com',
    role: 'User',
    tenantId: 'loadboard-sthaniya',
    branchId: '6',
    branchIds: ['6'],
  };

  const lalitpurReceipt = makeBranchReceipt('101', '6', 'Lalitpur', 'Lal');
  lalitpurReceipt.userName = lalitpurUser.name;
  lalitpurReceipt.bill.content.createdBy = {
    id: lalitpurUser.id,
    name: lalitpurUser.name,
    username: lalitpurUser.email,
  };
  const kathmanduReceipt = makeBranchReceipt('102', '2', 'Kathmandu', '05');

  it('locks ALL_BRANCHES overrides to view-only for non-admin User while keeping mutations strictly disabled (C1)', () => {
    const orgWideUserPermissions = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '6',
        branchScope: 'ALL_BRANCHES',
        branchIds: ['*'],
        allow: {
          BillResource: ['CREATE', 'READ', 'UPDATE', 'CORRECT', 'REPAIR_INVOICE', 'VOID', 'CANCEL', 'DELETE'],
        },
        deny: {},
      },
      lalitpurUser,
    );

    assert.equal(resolveLockedReceiptBranchName(orgWideUserPermissions, BRANCHES), undefined);
    assert.equal(canViewReceiptByScope(lalitpurReceipt, orgWideUserPermissions, BRANCHES), true);
    assert.equal(canViewReceiptByScope(kathmanduReceipt, orgWideUserPermissions, BRANCHES), true);

    assert.equal(canMutateReceiptInBranch(lalitpurReceipt, orgWideUserPermissions, lalitpurUser, BRANCHES), true);
    assert.equal(canMutateReceiptInBranch(kathmanduReceipt, orgWideUserPermissions, lalitpurUser, BRANCHES), false);

    // C1 (FE-18): ALL_BRANCHES override for non-admin strips update/void/delete/SMS (strictly view-only)
    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: orgWideUserPermissions,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: true },
    );

    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: kathmanduReceipt,
        permissions: orgWideUserPermissions,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: false },
    );
  });

  it('locks default branch User (hasUserOverride: false) and explicit single-branch override to their assigned branch', () => {
    const defaultUserPermissions = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        hasUserOverride: false,
        branchScope: 'OWN_BRANCH',
        branchIds: ['6'],
        allow: {
          BillResource: ['CREATE', 'READ'],
        },
        deny: {},
      },
      lalitpurUser,
    );
    assert.equal(resolveLockedReceiptBranchName(defaultUserPermissions, BRANCHES), 'Lalitpur');
    assert.equal(canViewReceiptByScope(lalitpurReceipt, defaultUserPermissions, BRANCHES), true);
    assert.equal(canViewReceiptByScope(kathmanduReceipt, defaultUserPermissions, BRANCHES), false);

    // Default User with empty branchIds falls back to assigned user branchId
    const defaultUserEmptyIds = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        hasUserOverride: false,
        branchScope: 'OWN_BRANCH',
        branchIds: [],
        allow: {
          BillResource: ['CREATE', 'READ'],
        },
        deny: {},
      },
      { ...lalitpurUser, branchIds: undefined },
    );
    assert.equal(resolveLockedReceiptBranchName(defaultUserEmptyIds, BRANCHES, lalitpurUser.branchId), 'Lalitpur');
    assert.equal(canViewReceiptByScope(lalitpurReceipt, defaultUserEmptyIds, BRANCHES, lalitpurUser.branchId), true);
    assert.equal(canViewReceiptByScope(kathmanduReceipt, defaultUserEmptyIds, BRANCHES, lalitpurUser.branchId), false);

    const branchScopedPermissions = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        hasUserOverride: true,
        branchScope: 'OWN_BRANCH',
        branchIds: ['6'],
        allow: {
          BillResource: ['CREATE', 'READ', 'REPAIR_INVOICE', 'VOID'],
        },
        deny: {
          BillResource: ['DELETE'],
        },
      },
      lalitpurUser,
    );

    assert.equal(resolveLockedReceiptBranchName(branchScopedPermissions, BRANCHES), 'Lalitpur');
    assert.equal(canViewReceiptByScope(lalitpurReceipt, branchScopedPermissions, BRANCHES), true);
    assert.equal(canViewReceiptByScope(kathmanduReceipt, branchScopedPermissions, BRANCHES), false);

    // Empty branchIds WITHOUT ALL_BRANCHES under explicit override must NEVER expose other branches for a standard User
    const emptyBranchIdsOwnScope = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        hasUserOverride: true,
        branchScope: 'OWN_BRANCH',
        branchIds: [],
        allow: {
          BillResource: ['CREATE', 'READ'],
        },
        deny: {},
      },
      { ...lalitpurUser, branchIds: undefined },
    );
    assert.equal(resolveLockedReceiptBranchName(emptyBranchIdsOwnScope, BRANCHES), 'Lalitpur');
    assert.equal(canViewReceiptByScope(lalitpurReceipt, emptyBranchIdsOwnScope, BRANCHES), true);
    assert.equal(canViewReceiptByScope(kathmanduReceipt, emptyBranchIdsOwnScope, BRANCHES), false);

    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: branchScopedPermissions,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: true, canVoid: true, canDelete: false, canSendSms: false, inActionBranch: true },
    );

    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: kathmanduReceipt,
        permissions: branchScopedPermissions,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: false, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: false },
    );
  });

  it('denies receipt viewing and all mutations when BillResource:READ is explicitly denied', () => {
    const readDeniedPermissions = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        branchIds: [],
        allow: {
          BillResource: ['CREATE', 'UPDATE'],
        },
        deny: {
          BillResource: ['READ'],
        },
      },
      lalitpurUser,
    );

    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: readDeniedPermissions,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: false, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: true },
    );
  });

  it('allows Admin with org-wide scope to view and mutate receipts across all branches', () => {
    const adminUser = {
      id: '3',
      name: 'System Admin',
      email: 'admin@narayanisangh.com',
      role: 'Admin',
      tenantId: 'loadboard-sthaniya',
      branchId: '2',
    };
    const adminPermissions = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'Admin',
        status: 'ACTIVE',
        branchIds: [],
        allow: {
          BillResource: ['CREATE', 'READ', 'UPDATE', 'CANCEL', 'VOID', 'CORRECT', 'REPAIR_INVOICE'],
        },
        deny: {
          BillResource: ['DELETE'],
        },
      },
      adminUser,
    );

    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: adminPermissions,
        user: adminUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: true, canVoid: true, canDelete: false, canSendSms: false, inActionBranch: true },
    );
  });

  it('prevents a logged-in User from editing, cancelling, or deleting receipts created by another user or admin even in the same branch', () => {
    const userWithRepairAndVoid = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        branchIds: ['6'],
        allow: {
          BillResource: ['CREATE', 'READ', 'UPDATE', 'CORRECT', 'REPAIR_INVOICE', 'VOID', 'CANCEL', 'DELETE'],
        },
        deny: {},
      },
      lalitpurUser,
    );

    const otherUserReceipt = makeBranchReceipt('103', '6', 'Lalitpur', 'Lal');
    otherUserReceipt.userName = 'Other Lalitpur Staff';
    otherUserReceipt.bill.content.createdBy = {
      id: '26',
      name: 'Other Lalitpur Staff',
      username: 'other@narayanisangh.com',
    };

    const adminCreatedReceipt = makeBranchReceipt('104', '6', 'Lalitpur', 'Lal');
    adminCreatedReceipt.userName = 'System Admin';
    adminCreatedReceipt.bill.content.createdBy = {
      id: '3',
      name: 'System Admin',
      username: 'admin@narayanisangh.com',
    };

    assert.equal(isReceiptCreatedByUser(lalitpurReceipt, lalitpurUser), true);
    assert.equal(isReceiptCreatedByUser(otherUserReceipt, lalitpurUser), false);
    assert.equal(isReceiptCreatedByUser(adminCreatedReceipt, lalitpurUser), false);

    // Own receipt + explicit admin permission -> allowed
    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: userWithRepairAndVoid,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: true, canVoid: true, canDelete: true, canSendSms: false, inActionBranch: true },
    );

    // Receipt created by another user in same branch -> read allowed, edit/cancel/delete denied
    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: otherUserReceipt,
        permissions: userWithRepairAndVoid,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: true },
    );

    // Receipt created by Admin in same branch -> read allowed, edit/cancel/delete denied
    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: adminCreatedReceipt,
        permissions: userWithRepairAndVoid,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: true },
    );

    // Fail-closed: when backend omits createdBy.id & createdBy.username, colliding display name must NOT grant User mutation
    const collidingDisplayNameReceipt = makeBranchReceipt('105', '6', 'Lalitpur', 'Lal');
    collidingDisplayNameReceipt.userName = lalitpurUser.name;
    collidingDisplayNameReceipt.bill.content.createdBy = undefined;
    assert.equal(isReceiptCreatedByUser(collidingDisplayNameReceipt, lalitpurUser), false);
    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: collidingDisplayNameReceipt,
        permissions: userWithRepairAndVoid,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: true },
    );

    // Own receipt without admin-granted edit/cancel permissions -> denied
    const userWithoutRepairOrVoid = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        branchIds: ['6'],
        allow: {
          BillResource: ['CREATE', 'READ'],
        },
        deny: {},
      },
      lalitpurUser,
    );
    assert.deepEqual(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: userWithoutRepairOrVoid,
        user: lalitpurUser,
        branches: BRANCHES,
      }),
      { canRead: true, canUpdate: false, canVoid: false, canDelete: false, canSendSms: false, inActionBranch: true },
    );
  });

  it('hides the SMS send icon in ReceiptActions unless SettingResource:MANAGE_SMS is granted for the action branch', () => {
    const userWithoutManageSms = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '6',
        branchScope: 'ALL_BRANCHES',
        branchIds: ['*'],
        allow: {
          BillResource: ['CREATE', 'PRINT', 'REPRINT', 'READ', 'VOID', 'CANCEL'],
          SettingResource: ['READ'],
        },
        deny: {},
      },
      lalitpurUser,
    );

    const noSmsAccess = resolveReceiptActionPermissions({
      receipt: lalitpurReceipt,
      permissions: userWithoutManageSms,
      user: lalitpurUser,
      branches: BRANCHES,
    });
    assert.equal(noSmsAccess.canSendSms, false);

    const queryClient = createQueryClient();
    const renderActions = (actionAccess: ReturnType<typeof resolveReceiptActionPermissions>) =>
      renderComponentHtml(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(
            AuthProvider,
            null,
            createElement(ReceiptActions, {
              receipt: lalitpurReceipt,
              onPrint: async () => {},
              printing: false,
              onDownload: async () => {},
              onSendSms: async () => {},
              onCancel: async () => {},
              onRepair: () => {},
              actionAccess,
              canCancel: true,
            }),
          ),
        ),
      );

    const hiddenSmsHtml = renderActions(noSmsAccess);
    assertContainsText(hiddenSmsHtml, 'रसिद प्रिन्ट');
    assertContainsText(hiddenSmsHtml, 'Download PDF');
    assertExcludesText(hiddenSmsHtml, 'भुक्तानी प्राप्त SMS पठाउनुहोस्');

    const userWithManageSms = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '6',
        branchScope: 'OWN_BRANCH',
        branchIds: ['6'],
        allow: {
          BillResource: ['CREATE', 'READ'],
          SettingResource: ['READ', 'MANAGE_SMS'],
        },
        deny: {},
      },
      lalitpurUser,
    );

    const ownBranchSmsAccess = resolveReceiptActionPermissions({
      receipt: lalitpurReceipt,
      permissions: userWithManageSms,
      user: lalitpurUser,
      branches: BRANCHES,
    });
    assert.equal(ownBranchSmsAccess.canSendSms, true);

    // C1 (FE-18): ALL_BRANCHES view-only override strips MANAGE_SMS even if present in allow
    const allBranchesWithSms = normalizePermissionsResponse(
      {
        schemaVersion: '1.0',
        scopeType: 'EFFECTIVE',
        tenantId: 'loadboard-sthaniya',
        role: 'User',
        status: 'ACTIVE',
        assignedBranchId: '6',
        branchScope: 'ALL_BRANCHES',
        branchIds: ['*'],
        allow: {
          BillResource: ['CREATE', 'READ'],
          SettingResource: ['READ', 'MANAGE_SMS'],
        },
        deny: {},
      },
      lalitpurUser,
    );
    assert.equal(
      resolveReceiptActionPermissions({
        receipt: lalitpurReceipt,
        permissions: allBranchesWithSms,
        user: lalitpurUser,
        branches: BRANCHES,
      }).canSendSms,
      false,
    );

    const otherBranchSmsAccess = resolveReceiptActionPermissions({
      receipt: kathmanduReceipt,
      permissions: userWithManageSms,
      user: lalitpurUser,
      branches: BRANCHES,
    });
    assert.equal(otherBranchSmsAccess.canSendSms, false);

    const visibleSmsHtml = renderActions(ownBranchSmsAccess);
    assertContainsText(visibleSmsHtml, 'भुक्तानी प्राप्त SMS पठाउनुहोस्');
    assertExcludesText(visibleSmsHtml, 'सुधार भयो');

    const repairedHtml = renderComponentHtml(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          AuthProvider,
          null,
          createElement(ReceiptActions, {
            receipt: {
              ...lalitpurReceipt,
              isRepaired: true,
              lastCorrection: { reason: 'भुक्तानी मिति गलत थियो', at: '2026-12-20T10:00:00Z' },
            },
            onPrint: async () => {},
            printing: false,
            onDownload: async () => {},
            onSendSms: async () => {},
            onCancel: async () => {},
            onRepair: () => {},
            actionAccess: noSmsAccess,
            canCancel: true,
          }),
        ),
      ),
    );
    assertContainsText(repairedHtml, 'सुधार भयो');
    assertContainsText(repairedHtml, 'receipt-repaired-badge');
  });

  it('renders receipt repair inline on-page with optional टिप्पणी and compulsory कारण fields', () => {
    const repairSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'receipts', 'components', 'ReceiptRepairView.tsx'),
      'utf8',
    );
    const actionsSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'receipts', 'components', 'ReceiptActions.tsx'),
      'utf8',
    );
    const listSource = fs.readFileSync(
      path.join(process.cwd(), 'features', 'receipts', 'components', 'ReceiptList.tsx'),
      'utf8',
    );

    assert.equal(repairSource.includes('<Dialog'), false);
    assert.ok(repairSource.includes('repair-reason-'));
    assert.ok(repairSource.includes('उदाहरण: भुक्तानी मिति गलत थियो'));
    assert.ok(repairSource.includes('सुधार गर्ने कारण अनिवार्य छ।'));
    assert.ok(repairSource.includes('!trimmedReason'));
    assert.ok(repairSource.includes('correction-note-'));
    assert.ok(repairSource.includes('टिप्पणी (ऐच्छिक)'));
    assert.ok(repairSource.includes('<Textarea'));
    assert.ok(repairSource.includes("(current.note ?? '').trim() !== (original.note ?? '').trim()"));
    assert.equal(actionsSource.includes('correctOpen'), false);
    assert.ok(listSource.includes('<ReceiptRepairView'));

    const repairHtml = renderComponentHtml(
      createElement(ReceiptRepairView, {
        receipt: {
          ...lalitpurReceipt,
          resourceContent: { ...lalitpurReceipt.bill.content },
        },
        onBack: () => {},
        onSubmit: async () => {},
      }),
    );
    assertContainsText(repairHtml, 'रसिद सुधार');
    assertContainsText(repairHtml, 'रसिदमा फर्कनुहोस्');
    assertContainsText(repairHtml, 'परिवर्तनको समीक्षा');
    assertContainsText(repairHtml, 'हालको विवरण');
    assertContainsText(repairHtml, 'तपाईंको सुधार');
    assertContainsText(repairHtml, 'टिप्पणी (ऐच्छिक)');
    assertContainsText(repairHtml, 'कारण');
    assertContainsText(repairHtml, 'सुधार सुरक्षित गर्नुहोस्');
    assert.ok(repairSource.includes('receipt.bill.content.items.length > 0'));
  });

  it('blocks vehicle number change confirmation in VehicleReconciliationView when permission is absent', () => {
    const billingVehicle = createTestBillingVehicle({
      tqmsVehicleId: 'veh-1',
      vehicleNumber: 'NA-6-KHA-1001',
    });
    const tqmsVehicle = createTestBillingVehicle({
      tqmsVehicleId: 'veh-1',
      vehicleNumber: 'BA PRA-03-001-KHA-1001',
    });
    const billingResource: VehicleResourceDocument = {
      id: 'res-1',
      resource: {},
      innerContent: {
        VehicleId: 'veh-1',
        VehicleNumber: 'NA-6-KHA-1001',
      },
      externalContent: {},
    };

    const html = renderComponentHtml(
      createElement(VehicleReconciliationView, {
        billingVehicle,
        tqmsVehicle,
        billingResource,
        diffs: [
          {
            key: 'vehicleNumber',
            label: 'सवारी नम्बर',
            billingValue: billingVehicle.vehicleNumber,
            tqmsValue: tqmsVehicle.vehicleNumber,
            isChanged: true,
          },
        ],
        receipts: [],
        isLoadingReceipts: false,
        receiptsError: null,
        isSubmitting: false,
        canConfirmNumberChange: false,
        onCancel: () => {},
        onConfirm: () => {},
      }),
    );

    assertContainsText(html, 'सवारी नम्बर परिवर्तन पुष्टि गर्ने अधिकार तपाईंलाई छैन।');
  });
});
