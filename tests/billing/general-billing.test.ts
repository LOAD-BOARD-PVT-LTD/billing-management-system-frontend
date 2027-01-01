import fs from 'node:fs';
import path from 'node:path';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildBillResourceContent } from '@/features/billing/api/bill-resource.api';
import { formatReceiptItemLabel } from '@/features/receipts/utils/receipt-item-label';
import {
  buildGroupedSettingsDocumentFromResolved,
  hasResolvedGeneralBillingSetting,
} from '@/features/settings/api/grouped-settings.api';
import {
  canBillAllTenantBranches,
  filterBranchesByAssignedBranch,
  isBillingBranchAllowed,
  resolveBillingAssignedBranchRestriction,
} from '@/features/billing/utils/billing-branch-access';
import { NAV_ITEMS, REPORT_NAV_ITEMS, canAccessDashboardPath } from '@/components/common/layout/navigation/sidebar-config';
import type { GeneralBillInput } from '@/features/billing/model/bill.types';

describe('3. General Billing & Feature Flags', () => {
  describe('Navigation & Sidebar constraints', () => {
    test('does not expose a standalone General Billing sidebar link', () => {
      const allNavLinks = [...NAV_ITEMS, ...REPORT_NAV_ITEMS];
      const generalBillingItem = allNavLinks.find(
        (item) => item.href.includes('general-billing') || item.key.toLowerCase().includes('generalbilling'),
      );
      assert.equal(generalBillingItem, undefined);
    });

    test('exposes /dashboard/billing-new for standard billing access', () => {
      const billingItem = NAV_ITEMS.find((item) => item.href === '/dashboard/billing-new');
      assert.ok(billingItem);
      assert.equal(billingItem?.adminOnly, undefined);
      assert.equal(canAccessDashboardPath('/dashboard/billing-new', false), true);
    });
  });

  describe('Entity & Branch Compatibility for General Billing', () => {
    type Branch = { id: string; name: string; code: string; status: string; billingEntityIds: string[] };
    type Entity = { id: string; entity: string; status: string };

    test('restricts assigned accounts to their branch and rejects mismatched bill branches', () => {
      const branches: Branch[] = [
        { id: 'B1', name: 'Branch 1', code: 'B1', status: 'ACTIVE', billingEntityIds: [] },
        { id: 'B2', name: 'Branch 2', code: 'B2', status: 'ACTIVE', billingEntityIds: [] },
      ];

      assert.deepEqual(
        filterBranchesByAssignedBranch(branches, ' B1 ').map((branch) => branch.id),
        ['B1'],
      );
      assert.equal(isBillingBranchAllowed('B1', 'B1'), true);
      assert.equal(isBillingBranchAllowed('B2', 'B1'), false);
      assert.equal(isBillingBranchAllowed('B2'), true);
    });

    test('allows Admin and SuperAdmin roles to bill across all tenant branches even with an assigned branch', () => {
      const branches: Branch[] = [
        { id: 'B1', name: 'Branch 1', code: 'B1', status: 'ACTIVE', billingEntityIds: [] },
        { id: 'B2', name: 'Branch 2', code: 'B2', status: 'ACTIVE', billingEntityIds: [] },
      ];

      assert.equal(canBillAllTenantBranches('Admin'), true);
      assert.equal(canBillAllTenantBranches(' admin '), true);
      assert.equal(canBillAllTenantBranches('SuperAdmin'), true);
      assert.equal(canBillAllTenantBranches('super_admin'), true);
      assert.equal(canBillAllTenantBranches('User'), false);
      assert.equal(canBillAllTenantBranches('Operator'), false);
      assert.equal(canBillAllTenantBranches('Cashier'), false);

      assert.equal(resolveBillingAssignedBranchRestriction('B1', 'Admin'), undefined);
      assert.equal(resolveBillingAssignedBranchRestriction('B1', 'SuperAdmin'), undefined);
      assert.equal(resolveBillingAssignedBranchRestriction('B1', 'User'), 'B1');
      assert.equal(resolveBillingAssignedBranchRestriction('B1', 'Operator'), 'B1');
      assert.equal(resolveBillingAssignedBranchRestriction('B1', 'Cashier'), 'B1');

      assert.deepEqual(
        filterBranchesByAssignedBranch(branches, 'B1', 'Admin').map((branch) => branch.id),
        ['B1', 'B2'],
      );
      assert.deepEqual(
        filterBranchesByAssignedBranch(branches, 'B1', 'SuperAdmin').map((branch) => branch.id),
        ['B1', 'B2'],
      );
      assert.deepEqual(
        filterBranchesByAssignedBranch(branches, 'B1', 'User').map((branch) => branch.id),
        ['B1'],
      );

      assert.equal(isBillingBranchAllowed('B2', 'B1', 'Admin'), true);
      assert.equal(isBillingBranchAllowed('B2', 'B1', 'SuperAdmin'), true);
      assert.equal(isBillingBranchAllowed('B2', 'B1', 'User'), false);
      assert.equal(isBillingBranchAllowed('B2', 'B1', 'Operator'), false);
      assert.equal(isBillingBranchAllowed('B2', 'B1', 'Cashier'), false);
    });

    function resolveGeneralBillingEntity(
      selectedBranchId: string,
      selectedEntityId: string,
      branches: Branch[],
      entities: Entity[],
    ): { availableEntities: Entity[]; resolvedEntityId: string } {
      const activeBranches = branches.filter((b) => b.status === 'ACTIVE');
      const activeEntities = entities.filter((e) => e.status === 'ACTIVE');
      const selectedBranch = activeBranches.find((b) => b.id === selectedBranchId);

      const availableEntities = selectedBranch?.billingEntityIds.length
        ? activeEntities.filter((e) => selectedBranch.billingEntityIds.includes(e.id))
        : activeEntities;

      const resolvedEntityId = availableEntities.some((e) => e.id === selectedEntityId)
        ? selectedEntityId
        : availableEntities.length === 1
          ? availableEntities[0].id
          : '';

      return { availableEntities, resolvedEntityId };
    }

    test('filters entities by branch compatibility when branch has configured billingEntityIds', () => {
      const branches: Branch[] = [
        { id: 'B1', name: 'Branch 1', code: 'B1', status: 'ACTIVE', billingEntityIds: ['E1'] },
      ];
      const entities: Entity[] = [
        { id: 'E1', entity: 'Main Entity', status: 'ACTIVE' },
        { id: 'E2', entity: 'Other Entity', status: 'ACTIVE' },
      ];

      const { availableEntities, resolvedEntityId } = resolveGeneralBillingEntity('B1', '', branches, entities);
      assert.equal(availableEntities.length, 1);
      assert.equal(availableEntities[0].id, 'E1');
      assert.equal(resolvedEntityId, 'E1');
    });

    test('excludes inactive entities even if listed in branch billingEntityIds', () => {
      const branches: Branch[] = [
        { id: 'B1', name: 'Branch 1', code: 'B1', status: 'ACTIVE', billingEntityIds: ['E1', 'E2'] },
      ];
      const entities: Entity[] = [
        { id: 'E1', entity: 'Active Entity', status: 'ACTIVE' },
        { id: 'E2', entity: 'Inactive Entity', status: 'INACTIVE' },
      ];

      const { availableEntities, resolvedEntityId } = resolveGeneralBillingEntity('B1', 'E2', branches, entities);
      assert.equal(availableEntities.length, 1);
      assert.equal(availableEntities[0].id, 'E1');
      assert.equal(resolvedEntityId, 'E1');
    });

    test('returns empty entity selection if no active entities are compatible', () => {
      const branches: Branch[] = [
        { id: 'B1', name: 'Branch 1', code: 'B1', status: 'ACTIVE', billingEntityIds: ['E99'] },
      ];
      const entities: Entity[] = [
        { id: 'E1', entity: 'Active Entity', status: 'ACTIVE' },
      ];

      const { availableEntities, resolvedEntityId } = resolveGeneralBillingEntity('B1', '', branches, entities);
      assert.equal(availableEntities.length, 0);
      assert.equal(resolvedEntityId, '');
    });
  });

  describe('General Bill Validation & Resource Construction', () => {
    function validateGeneralBill(input: {
      customerName: string;
      branch: { id: string; code: string; status: string } | null;
      entityId: string;
      fiscalYear: string;
      charges: Array<{ description: string; amount: string }>;
    }): string | null {
      if (!input.customerName.trim()) return 'ग्राहकको नाम आवश्यक छ।';
      if (!input.branch) return 'बिलिङ शाखा छान्नुहोस्।';
      if (!input.branch.code.trim()) return 'चयन गरिएको शाखाको कोड उपलब्ध छैन।';
      if (!input.entityId) return 'बिलिङ इकाइ छान्नुहोस्।';
      if (!input.fiscalYear) return 'सक्रिय आर्थिक वर्ष उपलब्ध छैन।';
      if (input.charges.length === 0) return 'हरेक शुल्क विवरण लेख्नुहोस् र मान्य रकम प्रविष्ट गर्नुहोस्।';
      const parsed = input.charges.map((c) => ({
        description: c.description.trim(),
        amount: Number(c.amount),
        rawAmount: c.amount,
      }));
      if (parsed.some((c) => !c.description || !c.rawAmount.trim() || !Number.isFinite(c.amount) || c.amount < 0)) {
        return 'हरेक शुल्क विवरण लेख्नुहोस् र मान्य रकम प्रविष्ट गर्नुहोस्।';
      }
      return null;
    }

    test('validates customer name requirement', () => {
      const err = validateGeneralBill({
        customerName: '   ',
        branch: { id: 'B1', code: 'B1', status: 'ACTIVE' },
        entityId: 'E1',
        fiscalYear: 'FY1',
        charges: [{ description: 'Hall Rental', amount: '5000' }],
      });
      assert.equal(err, 'ग्राहकको नाम आवश्यक छ।');
    });

    test('validates active branch and branch code', () => {
      const missingBranch = validateGeneralBill({
        customerName: 'Sita',
        branch: null,
        entityId: 'E1',
        fiscalYear: 'FY1',
        charges: [{ description: 'Hall Rental', amount: '5000' }],
      });
      assert.equal(missingBranch, 'बिलिङ शाखा छान्नुहोस्।');

      const blankCode = validateGeneralBill({
        customerName: 'Sita',
        branch: { id: 'B1', code: '  ', status: 'ACTIVE' },
        entityId: 'E1',
        fiscalYear: 'FY1',
        charges: [{ description: 'Hall Rental', amount: '5000' }],
      });
      assert.equal(blankCode, 'चयन गरिएको शाखाको कोड उपलब्ध छैन।');
    });

    test('validates charge rows: requires non-empty description and valid positive amount', () => {
      const emptyDesc = validateGeneralBill({
        customerName: 'Sita',
        branch: { id: 'B1', code: 'B1', status: 'ACTIVE' },
        entityId: 'E1',
        fiscalYear: 'FY1',
        charges: [{ description: '  ', amount: '5000' }],
      });
      assert.equal(emptyDesc, 'हरेक शुल्क विवरण लेख्नुहोस् र मान्य रकम प्रविष्ट गर्नुहोस्।');

      const negativeAmount = validateGeneralBill({
        customerName: 'Sita',
        branch: { id: 'B1', code: 'B1', status: 'ACTIVE' },
        entityId: 'E1',
        fiscalYear: 'FY1',
        charges: [{ description: 'Hall Rental', amount: '-500' }],
      });
      assert.equal(negativeAmount, 'हरेक शुल्क विवरण लेख्नुहोस् र मान्य रकम प्रविष्ट गर्नुहोस्।');

      const nonNumericAmount = validateGeneralBill({
        customerName: 'Sita',
        branch: { id: 'B1', code: 'B1', status: 'ACTIVE' },
        entityId: 'E1',
        fiscalYear: 'FY1',
        charges: [{ description: 'Hall Rental', amount: 'abc' }],
      });
      assert.equal(nonNumericAmount, 'हरेक शुल्क विवरण लेख्नुहोस् र मान्य रकम प्रविष्ट गर्नुहोस्।');
    });

    test('builds general bill BillResourcePayload with customer object and no vehicle object', () => {
      const generalInput: GeneralBillInput = {
        billingType: 'GENERAL',
        customer: {
          name: 'Narayani Logistics Pvt Ltd',
          phone: '9855012345',
          address: 'Bharatpur-10, Chitwan',
          panNumber: '302918273',
        },
        details: {
          branchId: 'BR-1',
          branchName: 'Head Office',
          branchCode: 'HO',
          branchAddress: 'Kathmandu',
          branchPhone: '01-440000',
          branchContactPerson: 'Manager',
          allowManualReceiptAmountOverride: false,
          fiscalYear: 'FY-8182',
          fiscalYearName: '2081/82',
          billingDate: '2081-06-01',
          periodStart: '',
          periodEnd: '',
          billingMonths: 0,
        },
        items: [
          {
            id: 'gen-1',
            title: 'Meeting Hall Rent',
            amount: 7500,
            entity: 'Sangh Chitwan',
            entityId: 'ENT-1',
            feeHeadId: '',
            isManual: true,
          },
        ],
        subtotal: 7500,
        discount: 0,
        paymentMethod: 'बैंक ट्रान्सफर',
        note: 'Annual general meeting booking',
      };

      const payload = buildBillResourceContent(generalInput);
      assert.equal(payload.billingType, 'GENERAL');
      assert.equal('vehicle' in payload, false);
      assert.ok(payload.customer);
      assert.equal(payload.customer.name, 'Narayani Logistics Pvt Ltd');
      assert.equal(payload.customer.panNumber, '302918273');
      assert.equal(payload.customer.phone, '9855012345');
      assert.equal(payload.subtotal, 7500);
      assert.equal(payload.total, 7500);
      assert.equal(payload.paymentMethod, 'बैंक ट्रान्सफर');

      const vatPayload = buildBillResourceContent({
        ...generalInput,
        vatAmount: 975,
        vatRatePct: 13,
        vatBillingEntityIds: ['ENT-1'],
      });
      assert.equal(vatPayload.total, 8475);
      assert.equal(vatPayload.vatAmount, 975);
      assert.equal(vatPayload.vatRatePct, 13);
      assert.deepEqual(vatPayload.vatBillingEntityIds, ['ENT-1']);
    });

    test('keeps payment date (भुक्तानी मिति) system-assigned and non-editable in both General and Vehicle billing forms', () => {
      const generalSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx'),
        'utf8',
      );
      const vehicleSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'billing', 'components', 'create-bill', 'VehicleBilling.tsx'),
        'utf8',
      );

      assert.equal(generalSource.includes('setBillingDate'), false);
      assert.match(generalSource, /<NepaliDatePicker\s+value=\{billingDate\}\s+isDisabled\s*\/>/u);
      assert.equal(vehicleSource.includes('setBillingDate'), false);
      assert.match(vehicleSource, /<NepaliDatePicker\s+value=\{billingDate\}\s+isDisabled\b/u);
    });

    test('removes ग्राहक खोज्नुहोस् and per-item टिप्पणी from General Billing UI while keeping कैफियत and receipt label compat', () => {
      const generalSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx'),
        'utf8',
      );

      assert.equal(generalSource.includes('ग्राहक खोज्नुहोस्'), false);
      assert.equal(generalSource.includes('SearchableCombobox'), false);
      assert.equal(generalSource.includes('<span>टिप्पणी</span>'), false);
      assert.equal(generalSource.includes('aria-label="टिप्पणी"'), false);
      assert.ok(generalSource.includes('टिप्पणी (ऐच्छिक)'));

      const payload = buildBillResourceContent({
        billingType: 'GENERAL',
        customer: {
          name: 'Test Customer',
          phone: '9800000000',
          address: 'Kathmandu',
          panNumber: '',
        },
        details: {
          branchId: 'BR-1',
          branchName: 'Head Office',
          branchCode: 'HO',
          branchAddress: 'Kathmandu',
          branchPhone: '',
          branchContactPerson: '',
          allowManualReceiptAmountOverride: false,
          fiscalYear: '2083/84',
          fiscalYearName: '2083/84',
          billingDate: '2026-12-08',
          periodStart: '',
          periodEnd: '',
          billingMonths: 0,
        },
        items: [
          {
            id: 'item-with-note',
            title: 'Hall Rent',
            amount: 5000,
            entity: 'Main Entity',
            entityId: 'ENT-1',
            feeHeadId: '',
            note: '  Second floor hall  ',
            isManual: true,
          },
          {
            id: 'item-without-note',
            title: 'Parking Fee',
            amount: 500,
            entity: 'Main Entity',
            entityId: 'ENT-1',
            feeHeadId: '',
            note: '   ',
            isManual: true,
          },
        ],
        subtotal: 5500,
        discount: 0,
        paymentMethod: 'नगद',
        note: '',
      });

      assert.equal(payload.items[0].note, 'Second floor hall');
      assert.equal('note' in payload.items[1], false);
      assert.equal(
        formatReceiptItemLabel({ title: 'Hall Rent', note: '  Second floor hall  ' }),
        'Hall Rent — Second floor hall',
      );
      assert.equal(formatReceiptItemLabel({ title: 'Parking Fee' }), 'Parking Fee');
    });

    test('renders सदस्यको नाम: on generated general bill PDFs instead of ग्राहकको नाम:', () => {
      const pdfGeneratorSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'receipts', 'services', 'receipt-pdf-generator.ts'),
        'utf8',
      );

      assert.equal(pdfGeneratorSource.includes('ग्राहकको नाम:'), false);
      assert.ok(pdfGeneratorSource.includes("label: 'सदस्यको नाम:'"));
    });

    test('sources generalBilling toggle from platform feature entitlements rather than env vars', () => {
      const organizationConstants = fs.readFileSync(
        path.join(process.cwd(), 'constants', 'organization.ts'),
        'utf8',
      );
      const billingNewClient = fs.readFileSync(
        path.join(process.cwd(), 'app', '(dashboard)', 'dashboard', 'billing-new', 'BillingNewClient.tsx'),
        'utf8',
      );

      assert.equal(organizationConstants.includes('NEXT_PUBLIC_ENABLE_GENERAL_BILLING'), false);
      assert.ok(billingNewClient.includes('useGroupedSettingsQuery'));
      assert.ok(billingNewClient.includes('settings.generalBilling.enabled === true'));

      const defaultDoc = buildGroupedSettingsDocumentFromResolved({ schemaVersion: 1 });
      assert.equal(defaultDoc?.settings.generalBilling.enabled, false);

      const enabledDoc = buildGroupedSettingsDocumentFromResolved({
        schemaVersion: 1,
        billing: { generalBilling: { enabled: true } },
      });
      assert.equal(enabledDoc?.settings.generalBilling.enabled, true);

      assert.equal(
        hasResolvedGeneralBillingSetting({
          schemaVersion: 1,
          billing: { vat: { enabled: false } },
        }),
        false,
      );
      assert.equal(
        hasResolvedGeneralBillingSetting({
          schemaVersion: 1,
          billing: { generalBilling: { enabled: false } },
        }),
        true,
      );
      assert.equal(
        hasResolvedGeneralBillingSetting({
          schemaVersion: 1,
          billing: { generalBilling: { enabled: true } },
        }),
        true,
      );

      const groupedSettingsHook = fs.readFileSync(
        path.join(process.cwd(), 'features', 'settings', 'hooks', 'useGroupedSettings.ts'),
        'utf8',
      );
      const featureManagement = fs.readFileSync(
        path.join(process.cwd(), 'features', 'platform', 'components', 'PlatformFeatureManagement.tsx'),
        'utf8',
      );
      const platformOverview = fs.readFileSync(
        path.join(process.cwd(), 'features', 'platform', 'hooks', 'usePlatformOverview.ts'),
        'utf8',
      );

      assert.ok(groupedSettingsHook.includes('options?.requireGeneralBilling === true'));
      assert.ok(groupedSettingsHook.includes('!hasResolvedGeneralBillingSetting(bootstrap?.settingsResolved)'));
      assert.ok(billingNewClient.includes('useGroupedSettingsQuery(undefined, { requireGeneralBilling: true })'));
      assert.ok(featureManagement.includes('useGroupedSettingsQuery(undefined, {'));
      assert.ok(featureManagement.includes('requireGeneralBilling: true'));
      assert.ok(platformOverview.includes('useGroupedSettingsQuery(undefined, {'));
      assert.ok(platformOverview.includes('requireGeneralBilling: true'));
    });

    test('renders सदस्य विवरण and सदस्यको नाम in GeneralBillingWorkspace and बिलिङ महिना input + defaultPeriodEndStrategy in VehicleBilling', () => {
      const generalSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx'),
        'utf8',
      );
      const vehicleBillingSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'billing', 'components', 'create-bill', 'VehicleBilling.tsx'),
        'utf8',
      );
      const vehicleSummarySource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'billing', 'components', 'vehicle-summary', 'VehicleSummary.tsx'),
        'utf8',
      );

      assert.ok(generalSource.includes('सदस्य विवरण'));
      assert.ok(generalSource.includes('सदस्यको नाम'));
      assert.equal(generalSource.includes('ग्राहक विवरण'), false);
      assert.equal(generalSource.includes('ग्राहकको नाम'), false);
      assert.ok(generalSource.includes('placeholder="9841234567"'));
      assert.equal(generalSource.includes('057-522338'), false);

      const receiptDetailsSource = fs.readFileSync(
        path.join(process.cwd(), 'features', 'receipts', 'components', 'ReceiptDetails.tsx'),
        'utf8',
      );
      assert.ok(receiptDetailsSource.includes("|| 'सदस्यको नाम'"));
      assert.equal(receiptDetailsSource.includes("|| 'ग्राहक'"), false);

      assert.ok(vehicleBillingSource.includes('बिलिङ महिना'));
      assert.ok(vehicleBillingSource.includes('defaultPeriodEndStrategy'));
      assert.ok(vehicleBillingSource.includes('resolveBillingAssignedBranchRestriction(assignedBranchId, userRole)'));

      assert.ok(vehicleSummarySource.includes('details?.VehicleId'));
      assert.ok(vehicleSummarySource.includes('#bluebookdetails'));
    });
  });
});
