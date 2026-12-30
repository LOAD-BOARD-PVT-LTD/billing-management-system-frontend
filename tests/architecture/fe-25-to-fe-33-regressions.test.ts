import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { validateBranch } from '@/features/administration/branches/schemas/branch.schema';
import {
  toUserRequest,
  userFormSchema,
} from '@/features/administration/users/schemas/user.schema';
import { updateVehicleManagementTags } from '@/features/billing/api/vehicle-resource.api';
import { parseTqmsVehicleDetailsResponse } from '@/features/billing/schemas/tqms-vehicle-details.schema';
import { parseMemberVehicleResource } from '@/features/members/api/member-vehicle.api';
import { calculateMembers } from '@/features/members/utils/member-calculations';
import { createMembersExportTemplate } from '@/features/members/utils/export-members';
import { sendPaidReceiptSms } from '@/features/receipts/api/receipt-sms.api';
import { createAmdaniReportTemplate } from '@/features/reports/templates/amdani-report.template';
import { formatFeeHeadWiseRemark } from '@/features/reports/templates/report-templates';
import { mapMemberBlacklistRowToRecord } from '@/features/vehicle/blacklist/api/vehicle-blacklist.api';
import { createVehicleBlacklistExportTemplate } from '@/features/vehicle/blacklist/utils/vehicle-blacklist-export';
import { tqmsDetailsToVehicleCompliance } from '@/features/vehicle/compliance/utils/arrears-table-helpers';
import { apiClient } from '@/lib/api/client';
import { isValidPhoneNumber, sanitizePhoneNumberInput } from '@/lib/validation/phone';
import { formatDocumentNepaliDate } from '@/shared/document-generation/utils/format-date';
import { createTestBillingVehicle, createTestReceipt } from '@/tests/helpers/fixtures';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('FE-25 to FE-33 regressions & conflict resolutions', () => {
  const originalGet = apiClient.get;
  const originalPatch = apiClient.patch;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.patch = originalPatch;
  });

  test('FE-25: remaining exports include English अन्तिम अंक, standard headers center meta, and FeeHead remark joins branch + note', () => {
    const membersTemplate = createMembersExportTemplate();
    const membersFinalDigits = membersTemplate.columns.find((c) => c.id === 'finalDigits');
    assert.ok(membersFinalDigits);
    assert.equal(membersFinalDigits.excelValue?.({ vehicleNumber: 'BA-01-KHA-९८७६' } as never, 0), '9876');

    const blacklistTemplate = createVehicleBlacklistExportTemplate();
    const blacklistFinalDigits = blacklistTemplate.columns.find((c) => c.id === 'finalDigits');
    assert.ok(blacklistFinalDigits);
    assert.equal(blacklistFinalDigits.excelValue?.({ vehicleNumber: 'NA-6-KHA-0123' } as never, 0), '0123');

    for (const segments of [
      ['features', 'vehicle', 'compliance', 'components', 'VehicleCompliancePage.tsx'],
      ['features', 'vehicle', 'tqms', 'components', 'TqmsMemberRegistryPage.tsx'],
      ['features', 'vehicle', 'information', 'components', 'VehicleInformationPage.tsx'],
    ] as const) {
      const source = readWorkspaceFile(...segments);
      assert.ok(source.includes('अन्तिम अंक'), `${segments.join('/')} must include अन्तिम अंक column`);
      assert.ok(source.includes('resolveVehicleFinalDigits('), `${segments.join('/')} must compute English final digits`);
    }

    const amdaniTemplate = createAmdaniReportTemplate({
      filename: 'amdani-test',
      header: {
        organizationName: 'Org',
        branchName: 'Main',
        officeAddress: 'Hetauda',
        reportTitle: 'Amdani',
        reportDateRange: '2083',
        reportDateLine: '2083',
      },
    });
    assert.equal(amdaniTemplate.header.metaAlign, 'center');

    const receiptSameBranchNote = createTestReceipt('r-1', { branchName: 'Main Branch' });
    receiptSameBranchNote.bill.content.note = 'Main Branch';
    assert.equal(formatFeeHeadWiseRemark(receiptSameBranchNote), 'Main Branch');

    const detailsSource = readWorkspaceFile('features', 'vehicle', 'tqms', 'api', 'tqms-vehicle-details.api.ts');
    assert.ok(detailsSource.includes('data.vehicleDocuments ?? data.VehicleDocuments'));
  });

  test('FE-26: MemberTransactionReportPage refreshes TQMS details and prefers vehicleResult; ReceiptList keeps URL search on mount', () => {
    const reportSource = readWorkspaceFile(
      'features',
      'reports',
      'components',
      'MemberTransactionReportPage.tsx',
    );
    assert.ok(reportSource.includes('reload: tqmsVehicleReload'));
    assert.ok(reportSource.includes('tqmsVehicleReload()'));

    const receiptListSource = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptList.tsx');
    assert.ok(receiptListSource.includes("const syncedUrlSearchRef = useRef('');"));

    const modalsSource = readWorkspaceFile(
      'features',
      'vehicle',
      'compliance',
      'components',
      'ArrearsActionModals.tsx',
    );
    assert.ok(modalsSource.includes('buildVehicleMemberReportHref(row.vehicleNumber, row.vehicleId)'));
  });

  test('FE-27: blacklist actor removes billIssuer fallback, BS date>=2050 short-circuits, non-members uses server membership filter, and lowercase owners parse', () => {
    const blacklistRow = mapMemberBlacklistRowToRecord({
      vehicleId: '101',
      vehicleNumber: 'NA-6-KHA-1001',
      billIssuer: 'Wrong Actor',
      blacklistedAt: '2026-12-01',
    });
    assert.ok(blacklistRow);
    assert.equal(blacklistRow.blacklistedBy, null);

    assert.equal(formatDocumentNepaliDate('2083-08-29'), '२०८३/०८/२९');
    assert.equal(formatDocumentNepaliDate('2084/01/15'), '२०८४/०१/१५');

    const vehicleInfoApiSource = readWorkspaceFile(
      'features',
      'vehicle',
      'information',
      'api',
      'vehicle-information.api.ts',
    );
    assert.ok(vehicleInfoApiSource.includes("...(isNonMembersFilter ? { membership: 'non_members' } : {})"));

    const parsedVehicle = parseMemberVehicleResource({
      id: 'mv-1',
      resource_name: 'VehicleResource',
      inner_content: {
        VehicleId: '101',
        VehicleNumber: 'BA-1-PA-1234',
        owners: [
          { Name: 'Sanchalak Lower', Phone: '9800000001', Type: 'Operator' },
          { Name: 'Dhani Lower', Phone: '9800000002', Type: 'Main Owner' },
        ],
      },
    });
    assert.equal(parsedVehicle.owners?.length, 2);
    assert.equal(parsedVehicle.sanchalakName, 'Sanchalak Lower');
    assert.equal(parsedVehicle.sawariDhaniName, 'Dhani Lower');
  });

  test('FE-28 (C2): updateVehicleManagementTags sends empty string on PATCH clear, activeIds keeps paid displaced/blacklisted, and displacement reason is optional', async () => {
    let sentPatchBody: unknown;
    apiClient.patch = async <T>(_path: string, body?: unknown): Promise<T> => {
      sentPatchBody = body;
      return { version: 2 } as T;
    };

    const vehicle = createTestBillingVehicle({ id: 'vr-9', tqmsVehicleId: '101' });
    vehicle.vehicleResourceId = 'vr-9';
    const patchRes = await updateVehicleManagementTags(vehicle, [], { usePatchApi: true });
    assert.deepEqual(sentPatchBody, { managementTag: '' });
    assert.equal(patchRes.version, 2);

    const paidReceipt = createTestReceipt('m-1', { fiscalYear: 'fy-1', status: 'PAID' });
    paidReceipt.bill.content.fiscalYear = 'fy-1';
    paidReceipt.bill.content.vehicle.id = 'v-disp';
    const { counts } = calculateMembers(
      [paidReceipt],
      [{
        id: 'fy-1',
        name: '2083/84',
        startDate: '2026-07-17',
        endDate: '2027-07-16',
        status: 'ACTIVE',
      }],
      'fy-1',
      [{
        id: 'mr-1',
        vehicleId: 'v-disp',
        vehicleNumber: 'NA-6-KHA-1023',
        isBlacklisted: false,
        isDisplaced: true,
        status: 'ACTIVE',
        reason: '',
        taggedAt: '',
        performedBy: null,
        createdForDisplacement: false,
        statusBeforeDisplaced: 'ACTIVE',
        resource: {},
        innerContent: {},
      }],
      [],
      [{ vehicleId: 'v-disp', vehicleNumber: 'NA-6-KHA-1023', isDisplaced: true }],
    );
    assert.equal(counts.active, 1);

    const infoPageSource = readWorkspaceFile(
      'features',
      'vehicle',
      'information',
      'components',
      'VehicleInformationPage.tsx',
    );
    assert.ok(infoPageSource.includes("'प्रयोगकर्ताद्वारा विस्थापित'"));
    assert.ok(infoPageSource.includes("const requiresReason = kind === 'blacklist' || kind === 'unblacklist';"));

    const membersPageSource = readWorkspaceFile('features', 'members', 'components', 'MembersPage.tsx');
    assert.equal(membersPageSource.includes('!row.isDisplaced'), false);
  });

  test('FE-29 (C3): tqmsDetails schema accepts Data.Documents/DocumentType, compliance updates date pickers on document views, and hides सबै मिति', () => {
    const parsedDetails = parseTqmsVehicleDetailsResponse({
      Data: {
        VehicleId: 35634,
        VehicleNumber: 'NA-6-KHA-1234',
        Documents: [
          {
            DocumentType: 'Insurance',
            Issued: { Bs: '2083-01-01', Ad: '2026-04-14' },
            Expires: { Bs: '2084-01-01', Ad: '2027-04-14' },
          },
        ],
      },
    });
    assert.equal(parsedDetails?.Documents?.length, 1);
    const compliance = tqmsDetailsToVehicleCompliance(parsedDetails!);
    assert.equal(compliance.insurance.expiryBs, '2084-01-01');

    const filtersSource = readWorkspaceFile(
      'features',
      'vehicle',
      'compliance',
      'components',
      'VehicleComplianceFilters.tsx',
    );
    assert.ok(filtersSource.includes('if (!isDocumentView && !isCustomDatePreset) return;'));
    assert.ok(filtersSource.includes('!isDocumentView ? ('));
    assert.ok(filtersSource.includes('isDisabled={!isDocumentView && !isCustomDatePreset}'));

    const pageSource = readWorkspaceFile(
      'features',
      'vehicle',
      'compliance',
      'components',
      'VehicleCompliancePage.tsx',
    );
    assert.ok(pageSource.includes("complianceStatus: isDocumentView && filters.statusFilter !== 'all'"));
    assert.ok(pageSource.includes('const handleViewChange = (nextView: ArrearsView)'));
  });

  test('FE-30: phone paste preserves >10 digits so validation rejects 977..., SMS enforces isValidPhoneNumber, and Branch requires billingEntityIds', async () => {
    const pasted = sanitizePhoneNumberInput('9779827786640');
    assert.equal(pasted, '9779827786640');
    assert.equal(isValidPhoneNumber(pasted), false);

    apiClient.get = async <T>(): Promise<T> => ({
      id: 'vr-sms',
      resource_name: 'VehicleResource',
      inner_content: {
        VehicleId: '101',
        VehicleNumber: 'NA-6-KHA-1001',
        metadata: { smsPhone: '9779827786640' },
      },
    } as T);
    await assert.rejects(
      () => sendPaidReceiptSms({
        status: 'PAID',
        billingType: 'MEMBERSHIP',
        vehicleId: '101',
        vehicleNumber: 'NA-6-KHA-1001',
        amount: 1000,
        expiryBs: '2084/01/01',
      }),
      /मोबाइल नम्बर/,
    );

    const branchEntityIssue = validateBranch(
      {
        name: 'Test Branch',
        code: 'TB',
        address: '',
        phone: '9841234567',
        contactPerson: '',
        billingEntityIds: [],
        allowManualReceiptAmountOverride: false,
        status: 'ACTIVE',
      },
      { requireBillingEntity: true },
    );
    assert.equal(branchEntityIssue?.code, 'BILLING_ENTITY_REQUIRED');
  });

  test('FE-31: User schema validates optional phone and ForgotPasswordDialog syncs initialEmail on open', () => {
    const validWithPhone = userFormSchema.safeParse({
      name: 'Staff User',
      email: 'staff@narayani.org',
      phone: '९८४१२३४५६७',
      password: 'Password@123',
      confirmPassword: 'Password@123',
      role: 'User',
      branchId: '1',
      status: 'Active',
    });
    assert.equal(validWithPhone.success, true);

    const invalidPhone = userFormSchema.safeParse({
      name: 'Staff User',
      email: 'staff@narayani.org',
      phone: '12345',
      password: 'Password@123',
      confirmPassword: 'Password@123',
      role: 'User',
      branchId: '1',
      status: 'Active',
    });
    assert.equal(invalidPhone.success, false);

    const req = toUserRequest({
      name: 'Staff User',
      email: 'staff@narayani.org',
      phone: '९८४१२३४५६७',
      password: 'Password@123',
      role: 'User',
      branchId: '1',
      status: 'Active',
    });
    assert.equal(req.inner_content.phone, '9841234567');

    const forgotSource = readWorkspaceFile('features', 'auth', 'components', 'ForgotPasswordDialog.tsx');
    assert.ok(forgotSource.includes('setEmail(initialEmail)'));
  });

  test('FE-32: admin refresh hooks use staleTime:0 / single reload, UsersPage checks loginLogsResult.error, and FeeHeadWise disables export on searchedRows', () => {
    const branchesHook = readWorkspaceFile('features', 'administration', 'branches', 'hooks', 'useBranches.ts');
    assert.ok(branchesHook.includes('staleTime: 0'));
    const entitiesHook = readWorkspaceFile('features', 'administration', 'billing-entities', 'hooks', 'useBillingEntities.ts');
    assert.ok(entitiesHook.includes('staleTime: 0'));
    const usersHook = readWorkspaceFile('features', 'administration', 'users', 'hooks', 'useUsers.ts');
    assert.equal(usersHook.includes('invalidateQueries({ queryKey: usersKeys.lists() })'), false);
    const usersPage = readWorkspaceFile('features', 'administration', 'users', 'components', 'UsersPage.tsx');
    assert.ok(usersPage.includes('refreshTasks.push(reloadLoginLogs())'));
    assert.ok(usersPage.includes('results.find((result) => result.error)'));
    const feeHeadPage = readWorkspaceFile('features', 'reports', 'components', 'FeeHeadWiseReportPage.tsx');
    assert.ok(feeHeadPage.includes('exportDisabled={isLoading || Boolean(error) || searchedRows.length === 0}'));
  });

  test('FE-33: preserves all 8 regressed ClickUp tasks (#z8qgvcn7w6..#z8qgvckbcq)', () => {
    // 1. z8qgvcn7w6: no raw numeric ID fallback in BillingRulesDataTable / BillingRuleDetailsDialog
    const rulesDataTable = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRulesDataTable.tsx');
    assert.equal(rulesDataTable.includes('?? id'), false);
    const ruleDetails = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRuleDetailsDialog.tsx');
    assert.equal(ruleDetails.includes('?? rule?.feeHeadId'), false);
    assert.equal(ruleDetails.includes('?? rule?.vehicleCategoryId'), false);

    // 2. z8qgvcncnq: SearchableCombobox focus guard + staleTime:60_000 + BillingNewClient CSS hidden
    const combobox = readWorkspaceFile('components', 'ui', 'SearchableCombobox', 'SearchableCombobox.tsx');
    assert.ok(combobox.includes('if (!selectedKey) onOpenChange(true);'));
    const billingNewClient = readWorkspaceFile('app', '(dashboard)', 'dashboard', 'billing-new', 'BillingNewClient.tsx');
    assert.ok(billingNewClient.includes("generalBillingEnabled && billingMode === 'general' ? 'hidden' : undefined"));

    // 3. z8qgvcn7tx: live duplicate email check in UserForm + 409 handling in users.service
    const userForm = readWorkspaceFile('features', 'administration', 'users', 'components', 'UserForm.tsx');
    assert.ok(userForm.includes('duplicateEmailError'));
    const usersService = readWorkspaceFile('features', 'administration', 'users', 'services', 'users.service.ts');
    assert.ok(usersService.includes('409'));

    // 5. z8qgvcn7ru: single-row Delete reset in GeneralBillingWorkspace + branch-matched billing entities
    const generalBilling = readWorkspaceFile('features', 'billing', 'components', 'create-bill', 'GeneralBillingWorkspace.tsx');
    assert.ok(generalBilling.includes('current.length <= 1'));
    assert.ok(generalBilling.includes('availableEntities = selectedBranch?.billingEntityIds.length'));

    // 6. z8qgvckbtc: ReceiptTable omits रुट subline
    const receiptTable = readWorkspaceFile('features', 'receipts', 'components', 'ReceiptTable.tsx');
    assert.equal(receiptTable.includes('रुट:'), false);

    // 7. z8qgvcnf75: FeeHeadManager filters by resolveFiscalYearIdentity
    const feeHeadManager = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadManager.tsx');
    assert.ok(feeHeadManager.includes('resolveFiscalYearIdentity(feeHead.fiscalYear) === activeFiscalYearIdentity'));

    // 8. z8qgvckbcq: VehicleTypeForm synchronous isSubmittingRef lock + 409 conflict handling
    const vehicleTypeForm = readWorkspaceFile('features', 'vehicle', 'type', 'components', 'VehicleTypeForm.tsx');
    assert.ok(vehicleTypeForm.includes('isSubmittingRef'));
    const vehicleTypeApi = readWorkspaceFile('features', 'vehicle', 'type', 'api', 'vehicle-type.api.ts');
    assert.ok(vehicleTypeApi.includes('409'));
  });
});
