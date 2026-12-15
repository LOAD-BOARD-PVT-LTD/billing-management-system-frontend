import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import {
  deriveOrganizationConfigFromTenantData,
  resolveOrganizationConfiguration,
} from '@/contexts/organization-context';
import { resolveColumnStorageKey } from '@/components/data-tables/useColumnPreferences';
import { formatReportOfficeAddress } from '@/features/reports/hooks/use-report-header-details';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import { createTestReceipt } from '@/tests/helpers/fixtures';
import { assertNoForbiddenPatterns, readWorkspaceFile } from '@/tests/helpers/source-assertions';

describe('Phase 4: Multi-Tenant SaaS Readiness, Dynamic Branding & Dead Mock Cleanup', () => {
  test('resolveOrganizationConfiguration isolates custom SaaS tenants from default Narayani branches and branding', () => {
    const state = resolveOrganizationConfiguration('pokhara-transport');

    assert.equal(state.organizationId, 'pokhara-transport');
    assert.equal(state.organization.organizationId, 'pokhara-transport');
    assert.deepEqual(state.organization.branches, []);
    assert.equal(state.organization.logoUrl, undefined);
    assert.equal(state.organization.officeAddress, undefined);
    assert.ok(!state.organization.nameNepali.includes('नारायणी'));
  });

  test('deriveOrganizationConfigFromTenantData hydrates organization metadata and active branches from API records', () => {
    const derived = deriveOrganizationConfigFromTenantData(
      'tenant-chitwan',
      [
        {
          id: 'ent-1',
          entity: 'चितवन यातायात संघ',
          registrationNumber: 'REG-900',
          panNumber: '601234567',
          contactPerson: 'Hari',
          email: 'info@chitwan.example',
          phoneNumber: '056-520000',
          hotlineNumber: '',
          website: 'https://chitwan.example',
          address: 'भरतपुर - १०, चितवन',
          status: 'ACTIVE',
          isDefault: true,
        },
        {
          id: 'ent-2',
          entity: 'भरतपुर शाखा यातायात संघ',
          registrationNumber: 'BR-901',
          panNumber: '601234568',
          contactPerson: 'Sita',
          email: 'bharatpur@example.com',
          phoneNumber: '056-520002',
          hotlineNumber: '',
          website: '',
          address: 'भरतपुर',
          status: 'ACTIVE',
          isDefault: true,
        },
        {
          id: 'ent-3',
          entity: 'भरतपुर सहायक इकाइ',
          registrationNumber: 'BR-902',
          panNumber: '601234569',
          contactPerson: 'Gita',
          email: 'bharatpur-alt@example.com',
          phoneNumber: '056-520003',
          hotlineNumber: '',
          website: '',
          address: 'भरतपुर',
          status: 'ACTIVE',
          isDefault: false,
        },
      ],
      [
        {
          id: 'br-1',
          name: 'भरतपुर',
          code: 'BHR',
          address: 'भरतपुर - १०',
          phone: '056-520001, 9855000001',
          contactPerson: 'Ram',
          billingEntityIds: ['ent-3', 'ent-2'],
          allowManualReceiptAmountOverride: false,
          status: 'ACTIVE',
        },
        {
          id: 'br-2',
          name: 'निष्क्रिय शाखा',
          code: 'OLD',
          address: 'कैलाली',
          phone: '091-520000',
          contactPerson: '',
          billingEntityIds: [],
          allowManualReceiptAmountOverride: false,
          status: 'INACTIVE',
        },
      ],
    );

    assert.equal(derived.organizationId, 'tenant-chitwan');
    assert.equal(derived.nameNepali, 'चितवन यातायात संघ');
    assert.equal(derived.officeAddress, 'भरतपुर - १०, चितवन');
    assert.equal(derived.panNumber, '601234567');
    assert.equal(derived.registrationNumber, 'REG-900');
    assert.deepEqual(derived.branches, [
      { name: 'भरतपुर', phoneNumbers: ['056-520001', '9855000001'], registrationNumber: 'BR-901' },
    ]);
    assert.ok(derived.regionalOfficeText?.includes('भरतपुर'));
    assert.ok(!derived.regionalOfficeText?.includes('निष्क्रिय शाखा'));
  });

  test('resolveBillBranding handles both minimal entity objects and full tenant organization config', () => {
    const bill = createTestReceipt('1').bill;

    const minimalBranding = resolveBillBranding(bill, [
      {
        id: '1',
        registrationNumber: '123',
        panNumber: '456',
      },
    ]);
    assert.equal(minimalBranding.registrationNumber, '123');
    assert.equal(minimalBranding.panNumber, '456');

    const fullBranding = resolveBillBranding(
      bill,
      [
        {
          id: '1',
          entity: 'पोखरा बस समिति',
          address: 'पृथ्वीचोक, पोखरा',
          registrationNumber: '789',
          panNumber: '987',
          isDefault: true,
        },
      ],
      {
        nameNepali: 'Fallback Org',
        officeAddress: 'Fallback Address',
        regionalOfficeText: '(शाखा: पोखरा)',
        logoUrl: '/custom-logo.png',
      },
    );

    assert.equal(fullBranding.name, 'पोखरा बस समिति');
    assert.equal(fullBranding.officeAddress, 'पृथ्वीचोक, पोखरा');
    assert.equal(fullBranding.regionalOfficeText, '(शाखा: पोखरा)');
    assert.equal(fullBranding.logoUrl, '/custom-logo.png');
    assert.equal(fullBranding.registrationNumber, '789');
    assert.equal(fullBranding.panNumber, '987');
  });

  test('resolveBillBranding prefers the registration number linked to the bill branch', () => {
    const bill = createTestReceipt('1').bill;
    const branding = resolveBillBranding(bill, [], {
      registrationNumber: 'ORG-900',
      branches: [
        { name: 'Main Branch', phoneNumbers: [], registrationNumber: 'BR-901' },
      ],
    });

    assert.equal(branding.registrationNumber, 'BR-901');
  });

  test('formatReportOfficeAddress uses actual branch address instead of hardcoded Hetauda', () => {
    assert.equal(
      formatReportOfficeAddress({ name: 'पोखरा शाखा', address: 'पृथ्वीचोक, कास्की' }),
      'पोखरा शाखा, पृथ्वीचोक, कास्की',
    );
    assert.equal(
      formatReportOfficeAddress({ name: 'पोखरा शाखा', address: 'पोखरा शाखा, पृथ्वीचोक' }),
      'पोखरा शाखा, पृथ्वीचोक',
    );
    assert.equal(
      formatReportOfficeAddress({ name: 'बुटवल शाखा', address: '' }, 'ट्राफिक चोक, रूपन्देही'),
      'बुटवल शाखा, ट्राफिक चोक, रूपन्देही',
    );
    assert.equal(formatReportOfficeAddress(undefined, ''), '—');
  });

  test('resolveColumnStorageKey scopes preferences per tenant when tenantId is active', () => {
    assert.equal(resolveColumnStorageKey('receipts:columns', null), 'receipts:columns');
    assert.equal(
      resolveColumnStorageKey('receipts:columns', 'tenant-a'),
      'receipts:columns::tenant:tenant-a',
    );
  });

  test('report header hook, SMS template preview, dashboard data, and dead stub files are cleaned up', () => {
    const reportHeaderHook = readWorkspaceFile('features', 'reports', 'hooks', 'use-report-header-details.ts');
    assertNoForbiddenPatterns(reportHeaderHook, ['हेटौंडा'], 'use-report-header-details.ts');

    const smsTemplatesControl = readWorkspaceFile('features', 'notifications', 'components', 'SmsTemplatesControl.tsx');
    assert.ok(smsTemplatesControl.includes('useOrganization()'));
    assertNoForbiddenPatterns(smsTemplatesControl, ['नारायणी यातायात व्यवसायी संघ'], 'SmsTemplatesControl.tsx');

    const dashboardDataSource = readWorkspaceFile('features', 'dashboard', 'data', 'dashboard-data.ts');
    assertNoForbiddenPatterns(
      dashboardDataSource,
      ['incomeTrend:', 'recentBillings:', 'राम प्रसाद अधिकारी'],
      'features/dashboard/data/dashboard-data.ts',
    );

    const removedFiles = [
      ['features', 'receipts', 'model', 'preview-receipts.ts'],
      ['features', 'receipts', 'components', 'ReceiptPreview.tsx'],
      ['features', 'receipts', 'components', 'ReceiptSummary.tsx'],
      ['features', 'receipts', 'index.ts'],
      ['features', 'vehicle', 'mappings', 'tqms-vehicle-type', 'index.ts'],
      ['features', 'vehicle', 'mappings', 'tqms-vehicle-type', 'schemas', 'tqms-vehicle-type.schema.ts'],
    ];
    for (const segments of removedFiles) {
      assert.equal(
        existsSync(join(process.cwd(), ...segments)),
        false,
        `${segments.join('/')} should have been removed`,
      );
    }
  });
});
