import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapBillingRuleResource,
  unwrapBillingRuleResource,
  listBillingRuleResources,
  createBillingRuleResource,
  updateBillingRuleResource,
  resolveBillingRuleVehicleCategories,
} from '@/features/billing-rules/api/billingRuleResource';
import { billingRulesApi } from '@/features/billing-rules/api/billingRulesApi';
import { apiClient } from '@/lib/api/client';
import type { BillingRule, BillingRuleConfig, FeeHead } from '@/features/billing-rules/model/types';
import { assertUniqueFeeHeadNames, findDuplicateFeeHead } from '@/features/billing-rules/utils/fee-head-name-validation';
import { appendNewRuleFeeHeadsToDisplayOrder, sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import { computeWorkspaceBillingSummary } from '@/features/billing/utils/compute-workspace-billing-summary';
import { sortBillingRules } from '@/features/billing-rules/utils/rule-grouping';
import { billingRuleSchema, findCrossScopeFeeHeadRule, findDuplicateRule, validateBillingRuleConfig, validateBillingRuleRecord } from '@/features/billing-rules/schemas/billingRuleSchema';
import { validateLinkedFeeRules } from '@/features/settings/api/linked-fee-rules.api';
import {
  getPeriodForFrequency,
  getPeriodLabel,
  getValidityForFrequency,
  validityOptionsByFrequency,
} from '@/features/billing-rules/utils/rule-period-policy';
import { createElement } from 'react';
import { readWorkspaceFile } from '@/tests/helpers/source-assertions';
import {
  assertContainsText,
  assertExcludesText,
  renderComponentHtml,
} from '@/tests/helpers/ui-test-utils';
import { FeeHeadManager } from '@/features/billing-rules/components/configuration/FeeHeadManager';
import { BillingRuleDetailsDialog } from '@/features/billing-rules/components/BillingRuleDetailsDialog';
import {
  decodeEditRuleId,
  resolveActiveEditingRule,
  resolveVehicleMatrixRuleIds,
} from '@/features/billing-rules/utils/vehicle-rule-edit-state';

describe('1. Billing Rule Configuration', () => {
  const originalGet = apiClient.get;
  const originalPost = apiClient.post;
  const originalPut = apiClient.put;
  const originalDelete = apiClient.delete;

  afterEach(() => {
    apiClient.get = originalGet;
    apiClient.post = originalPost;
    apiClient.put = originalPut;
    apiClient.delete = originalDelete;
  });

  describe('Fee head name uniqueness', () => {
    test('rejects duplicate names even when fee-head IDs differ', () => {
      assert.throws(
        () => assertUniqueFeeHeadNames([
          { id: 'fee-1', code: 'FEE-1', fiscalYear: 'fy-1', name: 'Road Tax', status: 'ACTIVE' },
          { id: 'fee-2', code: 'FEE-2', fiscalYear: 'fy-1', name: 'Road Tax', status: 'ACTIVE' },
        ]),
        /पहिले नै छ/u,
      );
    });

    describe('Fee head display order', () => {
      test('sorts by saved display order and preserves legacy order for unnumbered heads', () => {
        const feeHeads = [
          { id: 'fee-1', fiscalYear: 'fy-1', name: 'First', status: 'ACTIVE' as const },
          { id: 'fee-2', fiscalYear: 'fy-1', name: 'Second', status: 'ACTIVE' as const, displayOrder: 2 },
          { id: 'fee-3', fiscalYear: 'fy-1', name: 'Third', status: 'ACTIVE' as const, displayOrder: 0 },
        ];

        assert.deepEqual(
          sortFeeHeadsByDisplayOrder(feeHeads).map((feeHead) => feeHead.id),
          ['fee-3', 'fee-2', 'fee-1'],
        );
      });
    });

    describe('Billing rule frequency policy', () => {
      test('provides only validity choices matching the rule frequency and derives its period', () => {
        assert.deepEqual(
          validityOptionsByFrequency.ONE_TIME,
          [
            { value: 'SAME_DAY', label: 'उही दिन' },
            { value: 'END_OF_FISCAL_YEAR', label: 'आर्थिक वर्ष अन्त्य' },
          ],
        );
        assert.deepEqual(
          validityOptionsByFrequency.PERIODIC,
          [
            { value: 'SAME_DAY', label: 'उही दिन' },
            { value: 'END_OF_MONTH', label: 'महिना अन्त्य' },
          ],
        );
        assert.equal(getValidityForFrequency('PERIODIC', 'END_OF_FISCAL_YEAR'), 'SAME_DAY');
        assert.equal(getValidityForFrequency('ONE_TIME', 'END_OF_MONTH'), 'SAME_DAY');
        assert.equal(getPeriodForFrequency('ONE_TIME', 'SAME_DAY'), null);
        assert.equal(getPeriodForFrequency('ONE_TIME', 'END_OF_FISCAL_YEAR'), 'FISCAL_YEAR');
        assert.equal(getPeriodForFrequency('PERIODIC', 'SAME_DAY'), 'MONTH');
        assert.equal(getPeriodForFrequency('PERIODIC', 'END_OF_MONTH'), 'MONTH');
        assert.equal(getPeriodLabel(null), 'लागू हुँदैन');
      });

      test('rejects validity and period combinations that do not match frequency', () => {
        const baseRule = {
          id: 'rule-1',
          feeHeadId: 'fee-1',
          fiscalYear: 'year-1',
          billingEntityId: 'entity-1',
          scope: 'COMMON' as const,
          vehicleCategoryId: null,
          frequency: 'PERIODIC' as const,
          period: 'MONTH' as const,
          validity: 'END_OF_MONTH' as const,
          amount: 100,
          status: 'ACTIVE' as const,
        };

        assert.equal(billingRuleSchema.safeParse(baseRule).success, true);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          validity: 'SAME_DAY',
        }).success, true);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: 'vehicle-1',
          amount: 0,
        }).success, true);
        assert.equal(validateBillingRuleRecord({
          ...baseRule,
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: 'vehicle-1',
          amount: 0,
        }).isValid, true);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          period: 'FISCAL_YEAR',
        }).success, false);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          validity: 'END_OF_FISCAL_YEAR',
        }).success, false);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          period: 'FISCAL_YEAR',
          validity: 'END_OF_FISCAL_YEAR',
        }).success, false);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
        }).success, true);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          frequency: 'ONE_TIME',
          period: 'FISCAL_YEAR',
          validity: 'END_OF_FISCAL_YEAR',
        }).success, true);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          frequency: 'ONE_TIME',
          period: 'MONTH',
          validity: 'END_OF_MONTH',
        }).success, false);
        assert.equal(billingRuleSchema.safeParse({
          ...baseRule,
          frequency: 'ONE_TIME',
          period: null,
          validity: 'END_OF_FISCAL_YEAR',
        }).success, false);
      });
    });

    test('rejects names with case or repeated-whitespace differences in the same fiscal year', () => {
      assert.throws(
        () => assertUniqueFeeHeadNames([
          { id: 'fee-1', fiscalYear: 'fy-1', name: 'Road   Tax', status: 'INACTIVE' },
          { id: 'fee-2', fiscalYear: 'fy-1', name: ' road tax ', status: 'ACTIVE' },
        ]),
        /पहिले नै छ/u,
      );
    });

    test('allows the same fee-head name in different fiscal years', () => {
      assert.doesNotThrow(() => assertUniqueFeeHeadNames([
        { id: 'fee-1', fiscalYear: 'fy-1', name: 'Road Tax', status: 'ACTIVE' },
        { id: 'fee-2', fiscalYear: 'fy-2', name: ' road   tax ', status: 'ACTIVE' },
      ]));
    });

    test('allows updating an existing fee head without treating itself as a duplicate', () => {
      assert.doesNotThrow(() => assertUniqueFeeHeadNames([
        { id: 'fee-1', fiscalYear: 'fy-1', name: 'Updated name', status: 'ACTIVE' },
        { id: 'fee-2', fiscalYear: 'fy-1', name: 'Another fee', status: 'ACTIVE' },
      ]));
    });

    test('allows creating a fee head in a new fiscal year even if legacy duplicates exist in an older fiscal year', () => {
      const previousFeeHeads = [
        { id: 'legacy-1', fiscalYear: '2082/83', name: 'बिलम्ब बापत', status: 'ACTIVE' as const },
        { id: 'legacy-2', fiscalYear: '2082/83', name: 'बिलम्ब बापत', status: 'INACTIVE' as const },
      ];
      assert.doesNotThrow(() => assertUniqueFeeHeadNames(
        [
          ...previousFeeHeads,
          { id: 'new-1', fiscalYear: '2083/84', name: 'बिलम्ब बापत', status: 'ACTIVE' },
        ],
        previousFeeHeads,
      ));
      assert.throws(
        () => assertUniqueFeeHeadNames(
          [
            ...previousFeeHeads,
            { id: 'new-1', fiscalYear: '2083/84', name: 'बिलम्ब बापत', status: 'ACTIVE' },
            { id: 'new-2', fiscalYear: '2083/84', name: 'बिलम्ब बापत', status: 'ACTIVE' },
          ],
          previousFeeHeads,
        ),
        /पहिले नै छ/u,
      );
    });

    test('rejects duplicate names before issuing API writes', async () => {
      let writeCount = 0;
      apiClient.post = async <T>(): Promise<T> => { writeCount += 1; return undefined as T; };
      apiClient.put = async <T>(): Promise<T> => { writeCount += 1; return undefined as T; };
      const emptyConfig: BillingRuleConfig = {
        version: 1,
        feeHeads: [],
        fiscalYears: [],
        rules: [],
      };
      const config: BillingRuleConfig = {
        ...emptyConfig,
        feeHeads: [
          { id: 'fee-1', fiscalYear: 'fy-1', name: 'Road Tax', status: 'ACTIVE' },
          { id: 'fee-2', fiscalYear: 'fy-1', name: 'road tax', status: 'ACTIVE' },
        ],
      };

      await assert.rejects(
        billingRulesApi.save(config, emptyConfig),
        /पहिले नै छ/u,
      );
      assert.equal(writeCount, 0);
    });

    test('rejects a fee head used by both Common and Vehicle Type rules before API writes', async () => {
      let writeCount = 0;
      apiClient.post = async <T>(): Promise<T> => { writeCount += 1; return undefined as T; };
      apiClient.put = async <T>(): Promise<T> => { writeCount += 1; return undefined as T; };
      const config: BillingRuleConfig = {
        version: 1,
        feeHeads: [
          { id: 'fee-1', fiscalYear: 'year-1', name: 'Road Tax', status: 'ACTIVE' },
        ],
        fiscalYears: [],
        rules: [
          {
            id: 'common-rule',
            feeHeadId: 'fee-1',
            fiscalYear: 'year-1',
            billingEntityId: 'entity-1',
            scope: 'COMMON',
            vehicleCategoryId: null,
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 100,
            status: 'ACTIVE',
          },
          {
            id: 'vehicle-rule',
            feeHeadId: 'fee-1',
            fiscalYear: 'year-1',
            billingEntityId: 'entity-2',
            scope: 'VEHICLE_TYPE',
            vehicleCategoryId: 'vehicle-1',
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 100,
            status: 'ACTIVE',
          },
        ],
      };

      await assert.rejects(
        billingRulesApi.save(config, { version: 1, feeHeads: [], fiscalYears: [], rules: [] }),
        /Road Tax.*Common र Vehicle Type/u,
      );
      assert.equal(writeCount, 0);
    });

    test('rejects duplicate fee head names across canonicalized Nepali/English fiscal years and invisible characters', () => {
      assert.throws(
        () => assertUniqueFeeHeadNames([
          { id: 'fee-1', fiscalYear: '2083/84', name: 'धरौटी सापट', status: 'ACTIVE' },
          { id: 'fee-2', fiscalYear: '२०८३/८४', name: 'धरौटी\u200B  सापट ', status: 'ACTIVE' },
        ]),
        /पहिले नै छ/u,
      );

      assert.throws(
        () => assertUniqueFeeHeadNames([
          { id: 'fee-1', fiscalYear: '2083-84', name: 'नवीकरण शुल्क', status: 'ACTIVE' },
          { id: 'fee-2', fiscalYear: '2083/2084', name: 'नवीकरण शुल्क', status: 'ACTIVE' },
        ]),
        /पहिले नै छ/u,
      );
    });

    test('findDuplicateFeeHead detects same-fiscal-year duplicates while ignoring self and other fiscal years', () => {
      const existing = [
        { id: 'fh-1', fiscalYear: '2083/84', name: 'धरौटी सापट', status: 'ACTIVE' as const },
        { id: 'fh-2', fiscalYear: '2082/83', name: 'सदस्यता शुल्क', status: 'ACTIVE' as const },
      ];

      assert.equal(
        findDuplicateFeeHead(existing, { id: 'new-1', fiscalYear: '२०८३/८४', name: ' धरौटी   सापट ' })?.id,
        'fh-1',
      );
      assert.equal(
        findDuplicateFeeHead(existing, { id: 'fh-1', fiscalYear: '2083/84', name: 'धरौटी सापट' }),
        undefined,
      );
      assert.equal(
        findDuplicateFeeHead(existing, { id: 'new-2', fiscalYear: '2083/84', name: 'सदस्यता शुल्क' }),
        undefined,
      );
    });

    test('rejects reactivating an INACTIVE legacy duplicate while still allowing deactivation of a duplicate', () => {
      const previousFeeHeads = [
        { id: 'legacy-1', fiscalYear: '2083/84', name: 'धरौटी सापट', status: 'ACTIVE' as const },
        { id: 'legacy-2', fiscalYear: '2083/84', name: 'धरौटी सापट', status: 'INACTIVE' as const },
        { id: 'legacy-3', fiscalYear: '2083/84', name: 'धरौटी सापट', status: 'ACTIVE' as const },
      ];

      assert.doesNotThrow(() => assertUniqueFeeHeadNames(
        [
          previousFeeHeads[0],
          previousFeeHeads[1],
          { ...previousFeeHeads[2], status: 'INACTIVE' },
        ],
        previousFeeHeads,
      ));

      assert.throws(
        () => assertUniqueFeeHeadNames(
          [
            previousFeeHeads[0],
            { ...previousFeeHeads[1], status: 'ACTIVE' },
            previousFeeHeads[2],
          ],
          previousFeeHeads,
        ),
        /पहिले नै छ/u,
      );
    });

    test('wires live duplicate fee-head validation in FeeHeadDialog and FeeHeadManager', () => {
      const dialogSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadDialog.tsx');
      const managerSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadManager.tsx');

      assert.ok(dialogSource.includes('findDuplicateFeeHead'));
      assert.ok(dialogSource.includes('Boolean(duplicateFeeHead)'));
      assert.ok(managerSource.includes('existingFeeHeads={feeHeads}'));
    });
  });

  describe('404 Handling vs Network and Server Errors', () => {
    test('handles empty database: specific 404 for BillingRuleResource returns empty array', async () => {
      apiClient.get = async () => {
        throw new Error('Request failed (404): No resources found for resource name: BillingRuleResource');
      };
      const result = await listBillingRuleResources();
      assert.deepEqual(result, []);
    });

    test('rethrows unrelated 404 errors', async () => {
      apiClient.get = async () => {
        throw new Error('Request failed (404): Endpoint /foo not found');
      };
      await assert.rejects(
        async () => listBillingRuleResources(),
        /Request failed \(404\): Endpoint \/foo not found/,
      );
    });

    test('rethrows 500 server errors', async () => {
      apiClient.get = async () => {
        throw new Error('Request failed (500): Internal server error');
      };
      await assert.rejects(
        async () => listBillingRuleResources(),
        /Request failed \(500\)/,
      );
    });

    test('rethrows network/connection errors', async () => {
      apiClient.get = async () => {
        throw new Error('NetworkError when attempting to fetch resource.');
      };
      await assert.rejects(
        async () => listBillingRuleResources(),
        /NetworkError/,
      );
    });
  });

  describe('Resource parsing and normalization', () => {
    test('parses wrapped BillingRuleResource with valid rule, fee head, and fiscal year', () => {
      const rawPayload = {
        id: 101,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'COMMON',
          frequency: 'ONE_TIME',
          period: null,
          validity: 'END_OF_MONTH',
          amount: 500,
          status: 'ACTIVE',
          effectiveDate: '2081-01-01',
          meetingReference: 'Decision #42',
          feeHead: { id: 1, name: 'Registration Fee', status: 'ACTIVE' },
          fiscalYear: { id: 2, name: '2081/82', status: 'ACTIVE', isDefault: true },
        },
      };

      const doc = mapBillingRuleResource(rawPayload);
      assert.equal(doc.resourceId, '101');
      assert.equal(doc.config.rules.length, 1);
      assert.equal(doc.config.rules[0].scope, 'COMMON');
      assert.equal(doc.config.rules[0].period, null);
      assert.equal(doc.config.rules[0].validity, 'SAME_DAY');
      assert.equal(doc.config.rules[0].amount, 500);
      assert.equal(doc.config.rules[0].effectiveDate, '2081-01-01');
      assert.equal(doc.config.rules[0].meetingReference, 'Decision #42');
      assert.equal(doc.config.feeHeads[0].name, 'Registration Fee');
      assert.equal(doc.config.fiscalYears[0].name, '2081/82');
    });

    test('distinguishes COMMON vs VEHICLE_TYPE scope with vehicleCategoryId', () => {
      const vehicleTypePayload = {
        id: 202,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: 5,
          frequency: 'PERIODIC',
          period: 'MONTH',
          validity: 'END_OF_MONTH',
          amount: 1200,
          status: 'ACTIVE',
          feeHead: { id: 10, name: 'Monthly Route Fee' },
          fiscalYear: { id: 2, name: '2081/82' },
        },
      };

      const doc = mapBillingRuleResource(vehicleTypePayload);
      assert.equal(doc.config.rules[0].scope, 'VEHICLE_TYPE');
      assert.equal(doc.config.rules[0].vehicleCategoryId, '5');
      assert.equal(doc.config.rules[0].period, 'MONTH');
      assert.equal(doc.config.rules[0].validity, 'END_OF_MONTH');
    });

    test('preserves a zero amount for Vehicle Type rules', () => {
      const doc = mapBillingRuleResource({
        id: 208,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: 5,
          frequency: 'PERIODIC',
          period: 'MONTH',
          validity: 'END_OF_MONTH',
          amount: 0,
          status: 'ACTIVE',
          feeHead: { id: 10, name: 'Monthly Route Fee' },
          fiscalYear: { id: 2, name: '2081/82' },
        },
      });

      assert.equal(doc.config.rules.length, 1);
      assert.equal(doc.config.rules[0].amount, 0);
    });

    test('preserves ONE_TIME fiscal-year validity and auto-normalizes legacy PERIODIC END_OF_FISCAL_YEAR rules', () => {
      const oneTimeDoc = mapBillingRuleResource({
        id: 207,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: 5,
          frequency: 'ONE_TIME',
          period: 'FISCAL_YEAR',
          validity: 'END_OF_FISCAL_YEAR',
          amount: 1200,
          status: 'ACTIVE',
          feeHead: { id: 10, name: 'Annual Route Fee' },
          fiscalYear: { id: 2, name: '2081/82' },
        },
      });

      assert.equal(oneTimeDoc.config.rules[0].period, 'FISCAL_YEAR');
      assert.equal(oneTimeDoc.config.rules[0].validity, 'END_OF_FISCAL_YEAR');

      const periodicLegacyDoc = mapBillingRuleResource({
        id: 208,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: 5,
          frequency: 'PERIODIC',
          period: 'FISCAL_YEAR',
          validity: 'END_OF_FISCAL_YEAR',
          amount: 1200,
          status: 'ACTIVE',
          feeHead: { id: 10, name: 'Monthly Route Fee' },
          fiscalYear: { id: 2, name: '2081/82' },
        },
      });

      assert.equal(periodicLegacyDoc.config.rules[0].period, 'MONTH');
      assert.equal(periodicLegacyDoc.config.rules[0].validity, 'SAME_DAY');
    });

    test('rejects VEHICLE_TYPE rule if vehicleCategoryId is missing', () => {
      const invalidPayload = {
        id: 203,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: null,
          frequency: 'PERIODIC',
          period: 'MONTH',
          validity: 'END_OF_MONTH',
          amount: 1000,
          status: 'ACTIVE',
          feeHead: { id: 10, name: 'Fee' },
          fiscalYear: { id: 2, name: '2081/82' },
        },
      };

      const doc = mapBillingRuleResource(invalidPayload);
      assert.equal(doc.config.rules.length, 0);
    });

    test('rejects invalid amounts (NaN, Infinity, non-numeric)', () => {
      const invalidAmountPayload = {
        id: 204,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          scope: 'COMMON',
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
          amount: 'not-a-number',
          status: 'ACTIVE',
          feeHead: { id: 10, name: 'Fee' },
          fiscalYear: { id: 2, name: '2081/82' },
        },
      };

      const doc = mapBillingRuleResource(invalidAmountPayload);
      assert.equal(doc.config.rules.length, 0);
    });

    test('rejects unsupported scopes, frequencies, periods, or validities', () => {
      const invalidScope = {
        id: 205,
        resource_name: 'BillingRuleResource',
        inner_content: {
          scope: 'UNKNOWN_SCOPE',
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
          amount: 100,
          status: 'ACTIVE',
          feeHead: { id: 1, name: 'Fee' },
          fiscalYear: { id: 1, name: 'Year' },
        },
      };
      assert.equal(mapBillingRuleResource(invalidScope).config.rules.length, 0);

      const invalidFrequency = {
        id: 206,
        resource_name: 'BillingRuleResource',
        inner_content: {
          scope: 'COMMON',
          frequency: 'HOURLY',
          period: null,
          validity: 'SAME_DAY',
          amount: 100,
          status: 'ACTIVE',
          feeHead: { id: 1, name: 'Fee' },
          fiscalYear: { id: 1, name: 'Year' },
        },
      };
      assert.equal(mapBillingRuleResource(invalidFrequency).config.rules.length, 0);
    });

    test('normalizes live migrated VEHICLE_CATEGORY scope, YEAR period, FISCAL_YEAR validity, and null vehicleCategoryId with vehicleCategory name', () => {
      const annualDoc = mapBillingRuleResource({
        id: 14,
        resource_name: 'BillingRuleResource',
        inner_content: {
          scope: 'VEHICLE_CATEGORY',
          amount: 1500,
          period: 'YEAR',
          status: 'ACTIVE',
          feeHead: { id: 4, name: 'सदस्यता नविकरण शूल्क' },
          validity: 'FISCAL_YEAR',
          feeHeadId: '4',
          frequency: 'ONE_TIME',
          fiscalYear: '2083/84',
          billingEntityId: 1,
          vehicleCategory: 'कन्टेनर / बल्गर ६ चक्के',
          billingPeriodType: 'YEAR',
          vehicleCategoryId: 9,
          resourceType: 'BILLING_RULE',
        },
      });
      assert.equal(annualDoc.config.rules.length, 1);
      assert.equal(annualDoc.config.rules[0].scope, 'VEHICLE_TYPE');
      assert.equal(annualDoc.config.rules[0].period, 'FISCAL_YEAR');
      assert.equal(annualDoc.config.rules[0].validity, 'END_OF_FISCAL_YEAR');
      assert.equal(annualDoc.config.rules[0].vehicleCategoryId, '9');
      assert.equal(annualDoc.config.rules[0].vehicleCategoryName, 'कन्टेनर / बल्गर ६ चक्के');

      const nullCategoryIdDoc = mapBillingRuleResource({
        id: 32,
        resource_name: 'BillingRuleResource',
        inner_content: {
          scope: 'VEHICLE_CATEGORY',
          amount: 1500,
          period: 'YEAR',
          status: 'ACTIVE',
          feeHead: { id: 4, name: 'सदस्यता नविकरण शूल्क' },
          validity: 'FISCAL_YEAR',
          feeHeadId: '4',
          frequency: 'ONE_TIME',
          fiscalYear: '2083/84',
          billingEntityId: 1,
          vehicleCategory: 'बल्गर १४ चक्के',
          billingPeriodType: 'YEAR',
          vehicleCategoryId: null,
          resourceType: 'BILLING_RULE',
        },
      });
      assert.equal(nullCategoryIdDoc.config.rules.length, 1);
      assert.equal(nullCategoryIdDoc.config.rules[0].scope, 'VEHICLE_TYPE');
      assert.equal(nullCategoryIdDoc.config.rules[0].vehicleCategoryName, 'बल्गर १४ चक्के');
      assert.equal(nullCategoryIdDoc.config.rules[0].vehicleCategoryId, 'बल्गर १४ चक्के');

      const resolved = resolveBillingRuleVehicleCategories(
        {
          version: 1,
          feeHeads: [...annualDoc.config.feeHeads],
          fiscalYears: [...annualDoc.config.fiscalYears],
          rules: [...annualDoc.config.rules, ...nullCategoryIdDoc.config.rules],
        },
        [
          { id: '9', category: 'कन्टेनर / बल्गर ६ चक्के' },
          { id: '21', category: 'बल्गर  १४ चक्के' },
        ],
      );
      assert.equal(resolved.rules[0].vehicleCategoryId, '9');
      assert.equal(resolved.rules[1].vehicleCategoryId, '21');
      assert.strictEqual(resolveBillingRuleVehicleCategories(resolved, [
        { id: '9', category: 'कन्टेनर / बल्गर ६ चक्के' },
        { id: '21', category: 'बल्गर  १४ चक्के' },
      ]), resolved);
    });

    test('skips malformed rows in listBillingRuleResources without rejecting valid rules and fee heads', async () => {
      apiClient.get = async <T>(): Promise<T> => ([
        {
          id: 1,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'FEE_HEAD',
            name: 'प्रवेश सहयोग',
            code: 'DEFAULT',
            fiscalYear: '2083/84',
            status: 'ACTIVE',
          },
        },
        {
          id: 999,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'BILLING_RULE',
            scope: 'UNKNOWN_SCOPE',
            frequency: 'ONE_TIME',
            validity: 'SAME_DAY',
            amount: 100,
            status: 'ACTIVE',
            feeHead: { id: 1, name: 'प्रवेश सहयोग' },
            fiscalYear: '2083/84',
          },
        },
        {
          id: 52,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'BILLING_RULE',
            scope: 'COMMON',
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 0,
            status: 'ACTIVE',
            feeHead: { id: 3, name: 'विस्थापित सहयोग' },
            fiscalYear: '2083/84',
          },
        },
      ] as unknown as T);

      const docs = await listBillingRuleResources();
      assert.equal(docs.length, 2);
      assert.equal(docs[0].config.feeHeads[0]?.name, 'प्रवेश सहयोग');
      assert.equal(docs[1].config.rules[0]?.id, '52');
    });

    test('handles standalone FEE_HEAD and FISCAL_YEAR inner_content records', () => {
      const feeHeadDoc = mapBillingRuleResource({
        id: 301,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'FEE_HEAD',
          name: 'Annual Sangh Membership',
          code: 'ASM-01',
          fiscalYearId: 5,
          displayOrder: 4,
          status: 'ACTIVE',
        },
      });
      assert.equal(feeHeadDoc.config.feeHeads.length, 1);
      assert.equal(feeHeadDoc.config.feeHeads[0].id, '301');
      assert.equal(feeHeadDoc.config.feeHeads[0].name, 'Annual Sangh Membership');
      assert.equal(feeHeadDoc.config.feeHeads[0].fiscalYear, '5');
      assert.equal(feeHeadDoc.config.feeHeads[0].displayOrder, 4);

      const fiscalYearDoc = mapBillingRuleResource({
        id: 302,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'FISCAL_YEAR',
          name: '2082/83',
          code: '8283',
          startDate: '2082-04-01',
          endDate: '2083-03-31',
          status: 'ACTIVE',
          isDefault: false,
        },
      });
      assert.equal(fiscalYearDoc.config.fiscalYears.length, 1);
      assert.equal(fiscalYearDoc.config.fiscalYears[0].id, '302');
      assert.equal(fiscalYearDoc.config.fiscalYears[0].name, '2082/83');
    });

    test('throws if resource response is missing an ID', () => {
      const missingIdPayload = {
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'FEE_HEAD',
          name: 'No ID Fee',
        },
      };
      assert.throws(
        () => mapBillingRuleResource(missingIdPayload),
        /The BillingRuleResource response is missing its ID/,
      );
    });
  });

  describe('Merging and uniqueById deduplication', () => {
    test('merges multiple documents and deduplicates fee heads and fiscal years by ID', () => {
      const docs = [
        {
          id: 1,
          inner_content: {
            rules: [
              {
                id: 'R1',
                scope: 'COMMON',
                frequency: 'ONE_TIME',
                period: null,
                validity: 'SAME_DAY',
                amount: 100,
                status: 'ACTIVE',
                feeHead: { id: 'F1', name: 'Fee 1' },
                fiscalYear: { id: 'Y1', name: '2081/82' },
              },
            ],
            feeHeads: [{ id: 'F1', name: 'Fee 1', status: 'ACTIVE' }],
            fiscalYears: [{ id: 'Y1', name: '2081/82', status: 'ACTIVE' }],
          },
        },
        {
          id: 2,
          inner_content: {
            rules: [
              {
                id: 'R2',
                scope: 'COMMON',
                frequency: 'ONE_TIME',
                period: null,
                validity: 'SAME_DAY',
                amount: 200,
                status: 'ACTIVE',
                feeHead: { id: 'F1', name: 'Fee 1' },
                fiscalYear: { id: 'Y1', name: '2081/82' },
              },
            ],
          },
        },
      ];

      const unwrapped = unwrapBillingRuleResource(docs);
      assert.equal(unwrapped.rules.length, 2);
      assert.equal(unwrapped.feeHeads.length, 1);
      assert.equal(unwrapped.fiscalYears.length, 1);
      assert.equal(unwrapped.rules[0].id, 'R1');
      assert.equal(unwrapped.rules[1].id, 'R2');
    });
  });

  describe('CRUD Operations and Business Validations in billingRulesApi.save', () => {
    test('persists fee-head display-order changes', async () => {
      const writes: Array<{ id: string; displayOrder: number }> = [];
      apiClient.put = async <T>(path: string, body?: unknown): Promise<T> => {
        const request = body as {
          id: string | number;
          inner_content: { resourceType: string; displayOrder: number };
        };
        writes.push({
          id: String(request.id),
          displayOrder: request.inner_content.displayOrder,
        });
        return {
          id: request.id,
          resource_name: 'BillingRuleResource',
          inner_content: request.inner_content,
        } as T;
      };
      const feeHeads = [
        { id: 'fee-1', name: 'First', code: 'F1', fiscalYear: 'year-1', status: 'ACTIVE' as const, displayOrder: 0 },
        { id: 'fee-2', name: 'Second', code: 'F2', fiscalYear: 'year-1', status: 'ACTIVE' as const, displayOrder: 1 },
      ];
      const previousConfig: BillingRuleConfig = {
        version: 1,
        feeHeads,
        fiscalYears: [],
        rules: [],
      };
      const nextConfig: BillingRuleConfig = {
        ...previousConfig,
        feeHeads: [
          { ...feeHeads[1], displayOrder: 0 },
          { ...feeHeads[0], displayOrder: 1 },
        ],
      };

      const saved = await billingRulesApi.save(nextConfig, previousConfig);

      assert.deepEqual(writes, [
        { id: 'fee-2', displayOrder: 0 },
        { id: 'fee-1', displayOrder: 1 },
      ]);
      assert.deepEqual(
        saved.config.feeHeads.map((feeHead) => feeHead.displayOrder),
        [0, 1],
      );
    });

    test('throws if more than one default fiscal year is specified', async () => {
      const config: BillingRuleConfig = {
        version: 1,
        feeHeads: [],
        fiscalYears: [
          { id: '1', name: '2080/81', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' },
          { id: '2', name: '2081/82', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' },
        ],
        rules: [],
      };
      await assert.rejects(
        () => billingRulesApi.save(config, { version: 1, feeHeads: [], fiscalYears: [], rules: [] }),
        /आर्थिक वर्षमध्ये एउटा मात्र पूर्वनिर्धारित वर्ष छान्नुहोस्।/,
      );
    });

    test('throws if inactive fiscal year is set as default', async () => {
      const config: BillingRuleConfig = {
        version: 1,
        feeHeads: [],
        fiscalYears: [
          { id: '1', name: '2080/81', status: 'INACTIVE', isDefault: true, startDate: '', endDate: '' },
        ],
        rules: [],
      };
      await assert.rejects(
        () => billingRulesApi.save(config, { version: 1, feeHeads: [], fiscalYears: [], rules: [] }),
        /निष्क्रिय आर्थिक वर्षलाई पूर्वनिर्धारित बनाउन मिल्दैन।/,
      );
    });

    test('throws if fee head has no fiscal year ID when required', async () => {
      const config: BillingRuleConfig = {
        version: 1,
        feeHeads: [
          { id: 'fh-1', name: 'New Fee', code: 'NF', fiscalYear: null, status: 'ACTIVE' },
        ],
        fiscalYears: [],
        rules: [],
      };
      await assert.rejects(
        () => billingRulesApi.save(config, { version: 1, feeHeads: [], fiscalYears: [], rules: [] }),
        /शुल्क शीर्षकको आर्थिक वर्ष छान्नुहोस्।/,
      );
    });

    test('throws if billing rule fiscal year does not match fee head fiscal year', async () => {
      const config: BillingRuleConfig = {
        version: 1,
        feeHeads: [
          { id: 'fh-1', name: 'Fee A', code: 'FA', fiscalYear: 'year-1', status: 'ACTIVE' },
        ],
        fiscalYears: [
          { id: 'year-1', name: '2080/81', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' },
          { id: 'year-2', name: '2081/82', status: 'ACTIVE', isDefault: false, startDate: '', endDate: '' },
        ],
        rules: [
          {
            id: 'rule-1',
            feeHeadId: 'fh-1',
            fiscalYear: 'year-2',
            billingEntityId: null,
            scope: 'COMMON',
            vehicleCategoryId: null,
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 100,
            status: 'ACTIVE',
          },
        ],
      };

      await assert.rejects(
        () => billingRulesApi.save(config, { version: 1, feeHeads: [config.feeHeads[0]], fiscalYears: config.fiscalYears, rules: [] }),
        /शुल्क शीर्षक र बिलिङ नियमको आर्थिक वर्ष मिलेन।/,
      );
    });

    test('allows matching canonical fiscal year labels when the API returns a numeric fee-head fiscal year', async () => {
      apiClient.post = async <T>(path: string, payload?: unknown): Promise<T> => {
        const record = payload as { inner_content: { resourceType: string; name: string; fiscalYear: unknown } };
        assert.equal('fiscalYearId' in record.inner_content, false);
        if (record.inner_content.resourceType === 'FEE_HEAD') {
          return {
            id: 41,
            resource_name: 'BillingRuleResource',
            inner_content: {
              resourceType: 'FEE_HEAD',
              name: record.inner_content.name,
              fiscalYear: 5,
              status: 'ACTIVE',
            },
          } as T;
        }
        return {
          id: 42,
          resource_name: 'BillingRuleResource',
          inner_content: record.inner_content,
        } as T;
      };

      const config: BillingRuleConfig = {
        version: 1,
        feeHeads: [
          { id: 'fh-new', name: 'बिलम्ब बापत', code: 'LATE', fiscalYear: '2083/84', status: 'ACTIVE' },
        ],
        fiscalYears: [
          { id: '2083/84', code: '2083/84', name: '2083/84', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' },
        ],
        rules: [
          {
            id: 'rule-new',
            feeHeadId: 'fh-new',
            fiscalYear: '2083/84',
            billingEntityId: 'entity-1',
            scope: 'COMMON',
            vehicleCategoryId: null,
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 100,
            status: 'ACTIVE',
          },
        ],
      };

      const saved = await billingRulesApi.save(config, { version: 1, feeHeads: [], fiscalYears: config.fiscalYears, rules: [] });
      assert.equal(saved.config.feeHeads[0].fiscalYear, '2083/84');
      assert.equal(saved.config.rules[0].fiscalYear, '2083/84');
    });

    test('deletes removed rules without deleting unrelated resources', async () => {
      const deletedIds: string[] = [];
      apiClient.delete = async <T>(path: string): Promise<T> => {
        deletedIds.push(path);
        return undefined as unknown as T;
      };

      const previousConfig: BillingRuleConfig = {
        version: 1,
        feeHeads: [{ id: 'fh-1', name: 'Fee 1', code: 'F1', fiscalYear: 'y-1', status: 'ACTIVE' }],
        fiscalYears: [{ id: 'y-1', name: '2081/82', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' }],
        rules: [
          {
            id: 'rule-keep',
            feeHeadId: 'fh-1',
            fiscalYear: 'y-1',
            billingEntityId: null,
            scope: 'COMMON',
            vehicleCategoryId: null,
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 100,
            status: 'ACTIVE',
          },
          {
            id: 'rule-delete',
            feeHeadId: 'fh-1',
            fiscalYear: 'y-1',
            billingEntityId: null,
            scope: 'COMMON',
            vehicleCategoryId: null,
            frequency: 'ONE_TIME',
            period: null,
            validity: 'SAME_DAY',
            amount: 200,
            status: 'ACTIVE',
          },
        ],
      };

      const nextConfig: BillingRuleConfig = {
        ...previousConfig,
        rules: [previousConfig.rules[0]],
      };

      await billingRulesApi.save(nextConfig, previousConfig);
      assert.equal(deletedIds.length, 1);
      assert.ok(deletedIds[0].includes('rule-delete'));
      assert.ok(!deletedIds[0].includes('rule-keep'));
    });

    test('deduplicates concurrent fee-head creation requests with the same name and fiscal year', async () => {
      let postCount = 0;
      let releaseFirstPost: () => void = () => {};
      const deferredFirstPost = new Promise<void>((resolve) => {
        releaseFirstPost = resolve;
      });

      apiClient.post = async <T>(_path: string, payload?: unknown): Promise<T> => {
        postCount += 1;
        await deferredFirstPost;
        const record = payload as { inner_content: { name: string; fiscalYear: string } };
        assert.equal('fiscalYearId' in record.inner_content, false);
        return {
          id: 901,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'FEE_HEAD',
            name: record.inner_content.name,
            fiscalYear: record.inner_content.fiscalYear,
            status: 'ACTIVE',
          },
        } as T;
      };

      const previousConfig: BillingRuleConfig = {
        version: 1,
        feeHeads: [],
        fiscalYears: [
          { id: '2083/84', code: '2083/84', name: '2083/84', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' },
        ],
        rules: [],
      };

      const firstSave = billingRulesApi.save({
        ...previousConfig,
        feeHeads: [
          { id: 'uuid-click-1', code: '', fiscalYear: '2083/84', name: 'सदस्यता नवीकरण', status: 'ACTIVE' },
        ],
      }, previousConfig);

      const secondSave = billingRulesApi.save({
        ...previousConfig,
        feeHeads: [
          { id: 'uuid-click-2', code: '', fiscalYear: '2083/84', name: '  सदस्यता   नवीकरण ', status: 'ACTIVE' },
        ],
      }, previousConfig);

      await Promise.resolve();
      releaseFirstPost();

      const [firstResult, secondResult] = await Promise.all([firstSave, secondSave]);
      assert.equal(postCount, 1);
      assert.equal(firstResult.config.feeHeads[0]?.id, '901');
      assert.equal(secondResult.config.feeHeads[0]?.id, '901');
    });

    test('enforces single-submit locking in FeeHeadDialog and FeeHeadManager', () => {
      const dialogSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadDialog.tsx');
      const managerSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadManager.tsx');

      assert.ok(dialogSource.includes('isSubmittingRef'), 'FeeHeadDialog should use a synchronous ref guard');
      assert.ok(dialogSource.includes('const busy = isSaving || isSubmitting;'), 'FeeHeadDialog should disable inputs and Save while busy');
      assert.ok(dialogSource.includes('disabled={busy || !value.name.trim() || !value.fiscalYear || Boolean(duplicateFeeHead)}'), 'Save button should stay disabled while saving or duplicate');
      assert.ok(managerSource.includes('isSaving={isSaving}'), 'FeeHeadManager should forward isSaving to FeeHeadDialog');
      assert.ok(managerSource.includes('isSubmittingFeeHeadRef'), 'FeeHeadManager should guard rapid repeated submissions');
    });
  });

  describe('BillingRuleResource parsing and legacy fiscalYearId resolution in billingRulesApi.list', () => {
    test('parses string inner_content, string fiscalYear, FEE_HEAD with fiscalYear, and ONE_TIME rule with omitted period', () => {
      const ruleDoc = mapBillingRuleResource({
        id: 701,
        resource_name: 'BillingRuleResource',
        inner_content: JSON.stringify({
          resourceType: 'BILLING_RULE',
          scope: 'COMMON',
          frequency: 'ONE_TIME',
          validity: 'SAME_DAY',
          amount: 250,
          status: 'ACTIVE',
          feeHead: { id: 21, name: 'सदस्यता शुल्क', fiscalYear: '२०८२/८३' },
          fiscalYear: '2082/83',
        }),
      });
      assert.equal(ruleDoc.config.rules.length, 1);
      assert.equal(ruleDoc.config.rules[0].fiscalYear, '2082/83');
      assert.equal(ruleDoc.config.rules[0].period, null);
      assert.equal(ruleDoc.config.feeHeads[0].fiscalYear, '2082/83');

      const feeHeadDoc = mapBillingRuleResource({
        id: 702,
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'FEE_HEAD',
          name: 'वार्षिक शुल्क',
          fiscalYear: '2082/83',
          status: 'ACTIVE',
        },
      });
      assert.equal(feeHeadDoc.config.feeHeads[0].fiscalYear, '2082/83');
    });

    test('resolves legacy UUID fiscalYearIds via SettingResource cross-references and effectiveDate, and preserves unmapped IDs', async () => {
      const billingResources = [
        {
          id: 3,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'FEE_HEAD',
            name: 'स्रोत शुल्क',
            fiscalYearId: '15f21721-50e8-41af-9596-9d8cdb8d6a16',
            status: 'ACTIVE',
          },
        },
        {
          id: 21,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'FEE_HEAD',
            name: 'लिंक शुल्क',
            fiscalYearId: 'uuid-from-linked-only',
            status: 'ACTIVE',
          },
        },
        {
          id: 5,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'BILLING_RULE',
            scope: 'VEHICLE_TYPE',
            vehicleCategoryId: 4,
            frequency: 'PERIODIC',
            period: 'MONTH',
            validity: 'END_OF_MONTH',
            amount: 500,
            status: 'ACTIVE',
            feeHead: { id: 3, name: 'स्रोत शुल्क' },
            fiscalYearId: '15f21721-50e8-41af-9596-9d8cdb8d6a16',
          },
        },
        {
          id: 6,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'BILLING_RULE',
            scope: 'COMMON',
            frequency: 'ONE_TIME',
            validity: 'SAME_DAY',
            amount: 300,
            status: 'ACTIVE',
            effectiveDate: '2025-07-17',
            feeHead: { id: 3, name: 'स्रोत शुल्क' },
            fiscalYearId: 'uuid-ad-date-2082',
          },
        },
        {
          id: 7,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'BILLING_RULE',
            scope: 'COMMON',
            frequency: 'ONE_TIME',
            validity: 'SAME_DAY',
            amount: 400,
            status: 'ACTIVE',
            effectiveDate: '२०८२-०४-०५',
            feeHead: { id: 3, name: 'स्रोत शुल्क' },
            fiscalYearId: 'uuid-bs-date-2082',
          },
        },
        {
          id: 8,
          resource_name: 'BillingRuleResource',
          inner_content: {
            resourceType: 'BILLING_RULE',
            scope: 'COMMON',
            frequency: 'ONE_TIME',
            validity: 'SAME_DAY',
            amount: 999,
            status: 'ACTIVE',
            feeHead: { id: 3, name: 'स्रोत शुल्क' },
            fiscalYearId: 'legacy-unmapped-uuid',
          },
        },
      ];

      const settingResources = [
        {
          id: 1,
          resource_name: 'SettingResource',
          inner_content: {
            schemaVersion: 1,
            integrations: { tqms: { SanghBranch: 'Loadboard sthaniya' } },
            fiscalYear: { selector: { yearsBack: 4, yearsForward: 1, archivedYears: [] } },
            billing: {
              arrears: {
                monthlyPaid: { enabled: true, fiscalYear: '2082/83', billingRuleId: '5' },
                paidExpired: { enabled: true, billingRuleId: '5' },
              },
              linkedFeeRules: {
                enabled: true,
                rules: [
                  {
                    id: 'link-1',
                    active: true,
                    fiscalYear: '2082/83',
                    sourceFeeHeadId: '3',
                    linkedFeeHeadId: '21',
                    oncePerFiscalYear: true,
                  },
                ],
              },
            },
          },
        },
      ];

      apiClient.get = async <T>(path: string): Promise<T> => {
        if (path.includes('BillingRuleResource')) return billingResources as T;
        if (path.includes('SettingResource')) return settingResources as T;
        throw new Error(`Unexpected GET ${path}`);
      };

      const doc = await billingRulesApi.list();
      const rule5 = doc.config.rules.find((r) => r.id === '5');
      const rule6 = doc.config.rules.find((r) => r.id === '6');
      const rule7 = doc.config.rules.find((r) => r.id === '7');
      const rule8 = doc.config.rules.find((r) => r.id === '8');
      const feeHead3 = doc.config.feeHeads.find((fh) => fh.id === '3');
      const feeHead21 = doc.config.feeHeads.find((fh) => fh.id === '21');

      assert.equal(rule5?.fiscalYear, '2082/83');
      assert.equal(rule6?.fiscalYear, '2082/83');
      assert.equal(rule7?.fiscalYear, '2082/83');
      assert.equal(rule8?.fiscalYear, 'legacy-unmapped-uuid');
      assert.equal(feeHead3?.fiscalYear, '2082/83');
      assert.equal(feeHead21?.fiscalYear, '2082/83');
      assert.ok(doc.config.fiscalYears.some((y) => y.id === '2082/83'));
      assert.ok(doc.config.fiscalYears.some((y) => y.id === 'legacy-unmapped-uuid'));
    });
  });

  describe('Duplicate Billing Rules, Fee Heads, and Linked Fee Rules Prevention', () => {
    const baseCommon = {
      id: 'rule-common-1',
      feeHeadId: 'fh-common',
      fiscalYear: '2083/84',
      billingEntityId: 'entity-1',
      scope: 'COMMON' as const,
      vehicleCategoryId: null,
      frequency: 'ONE_TIME' as const,
      period: null,
      validity: 'SAME_DAY' as const,
      amount: 500,
      status: 'ACTIVE' as const,
    };

    const baseConfig: BillingRuleConfig = {
      version: 1,
      feeHeads: [
        { id: 'fh-common', code: 'C1', fiscalYear: '2083/84', name: 'सदस्यता शुल्क', status: 'ACTIVE' },
        { id: 'fh-veh', code: 'V1', fiscalYear: '2083/84', name: 'मासिक शुल्क', status: 'ACTIVE' },
      ],
      fiscalYears: [
        { id: '2083/84', code: '2083/84', name: '2083/84', status: 'ACTIVE', isDefault: true, startDate: '', endDate: '' },
        { id: '2084/85', code: '2084/85', name: '2084/85', status: 'ACTIVE', isDefault: false, startDate: '', endDate: '' },
      ],
      rules: [baseCommon],
    };

    test('blocks active Common Rules with same fiscalYear, feeHeadId, and billingEntityId regardless of frequency/validity/amount', () => {
      assert.ok(findDuplicateRule([baseCommon], {
        ...baseCommon,
        id: 'rule-common-2',
      }));

      assert.ok(findDuplicateRule([baseCommon], {
        ...baseCommon,
        id: 'rule-common-3',
        frequency: 'PERIODIC',
        period: 'MONTH',
        validity: 'END_OF_MONTH',
        amount: 750,
      }));

      assert.ok(findDuplicateRule([baseCommon], {
        ...baseCommon,
        id: 'rule-common-4',
        fiscalYear: '२०८३/८४',
      }));
    });

    test('blocks identical INACTIVE duplicate rules while still permitting revised prices', () => {
      const inactiveOld = {
        ...baseCommon,
        id: 'rule-old-500',
        status: 'INACTIVE' as const,
      };

      assert.ok(findDuplicateRule([inactiveOld], {
        ...inactiveOld,
        id: 'rule-dup-inactive-500',
      }));

      assert.equal(
        findDuplicateRule([inactiveOld], {
          ...baseCommon,
          id: 'rule-new-active-600',
          amount: 600,
        }),
        null,
      );
    });

    test('allows the same Fee Head across different Billing Entities or Fiscal Years', () => {
      assert.equal(
        findDuplicateRule([baseCommon], {
          ...baseCommon,
          id: 'rule-diff-entity',
          billingEntityId: 'entity-2',
        }),
        null,
      );
      assert.equal(
        findDuplicateRule([baseCommon], {
          ...baseCommon,
          id: 'rule-diff-fy',
          fiscalYear: '2084/85',
        }),
        null,
      );
    });

    test('blocks creating, editing, or cross-scope duplicating Common and Vehicle Type rules in billingRulesApi.save before API writes', async () => {
      let writeCount = 0;
      apiClient.post = async <T>(): Promise<T> => { writeCount += 1; return undefined as T; };
      apiClient.put = async <T>(): Promise<T> => { writeCount += 1; return undefined as T; };

      await assert.rejects(
        () => billingRulesApi.save({
          ...baseConfig,
          rules: [
            baseCommon,
            { ...baseCommon, id: 'rule-common-dup', amount: 500 },
          ],
        }, baseConfig),
        /समान विवरण भएको बिलिङ नियम पहिले नै छ।/u,
      );
      assert.equal(writeCount, 0);

      const twoDistinctEntities: BillingRuleConfig = {
        ...baseConfig,
        rules: [
          baseCommon,
          { ...baseCommon, id: 'rule-common-e2', billingEntityId: 'entity-2' },
        ],
      };
      await assert.rejects(
        () => billingRulesApi.save({
          ...twoDistinctEntities,
          rules: [
            baseCommon,
            { ...baseCommon, id: 'rule-common-e2', billingEntityId: 'entity-1' },
          ],
        }, twoDistinctEntities),
        /समान विवरण भएको बिलिङ नियम पहिले नै छ।/u,
      );
      assert.equal(writeCount, 0);

      await assert.rejects(
        () => billingRulesApi.save({
          ...baseConfig,
          rules: [
            {
              ...baseCommon,
              id: 'rule-veh-1',
              feeHeadId: 'fh-veh',
              scope: 'VEHICLE_TYPE',
              vehicleCategoryId: 'cat-1',
            },
            {
              ...baseCommon,
              id: 'rule-veh-2',
              feeHeadId: 'fh-veh',
              scope: 'VEHICLE_TYPE',
              vehicleCategoryId: 'cat-1',
              billingEntityId: 'entity-2',
            },
          ],
        }, { ...baseConfig, rules: [] }),
        /समान विवरण भएको बिलिङ नियम पहिले नै छ।/u,
      );
      assert.equal(writeCount, 0);

      assert.ok(findCrossScopeFeeHeadRule([baseCommon], {
        ...baseCommon,
        id: 'rule-cross-scope',
        fiscalYear: '२०८३/८४',
        scope: 'VEHICLE_TYPE',
        vehicleCategoryId: 'cat-1',
      }));

      const validation = validateBillingRuleConfig({
        ...baseConfig,
        rules: [baseCommon, { ...baseCommon, id: 'rule-common-dup' }],
      });
      assert.equal(validation.isValid, false);
    });

    test('allows deleting one legacy duplicate rule without failing diff-aware validation', async () => {
      const deletedPaths: string[] = [];
      apiClient.delete = async <T>(path: string): Promise<T> => {
        deletedPaths.push(path);
        return undefined as T;
      };

      const previousWithDup: BillingRuleConfig = {
        ...baseConfig,
        rules: [
          baseCommon,
          { ...baseCommon, id: 'rule-legacy-dup' },
        ],
      };

      await billingRulesApi.save(baseConfig, previousWithDup);
      assert.equal(deletedPaths.length, 1);
      assert.ok(deletedPaths[0]?.includes('rule-legacy-dup'));
    });

    test('deduplicates concurrent identical rule creation requests in billingRulesApi.save', async () => {
      let postCount = 0;
      let releaseFirst: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });

      apiClient.post = async <T>(_path: string, payload?: unknown): Promise<T> => {
        postCount += 1;
        await gate;
        const body = payload as { inner_content: Record<string, unknown> };
        return {
          id: 950,
          resource_name: 'BillingRuleResource',
          inner_content: body.inner_content,
        } as T;
      };

      const prevNoRules: BillingRuleConfig = { ...baseConfig, rules: [] };
      const firstCreate = billingRulesApi.save({
        ...prevNoRules,
        rules: [{ ...baseCommon, id: 'click-1' }],
      }, prevNoRules);
      const secondCreate = billingRulesApi.save({
        ...prevNoRules,
        rules: [{ ...baseCommon, id: 'click-2' }],
      }, prevNoRules);

      await Promise.resolve();
      releaseFirst();

      const [r1, r2] = await Promise.all([firstCreate, secondCreate]);
      assert.equal(postCount, 1);
      assert.equal(r1.config.rules[0]?.id, '950');
      assert.equal(r2.config.rules[0]?.id, '950');
    });

    test('normalizes Nepali digits in fee head names and fiscal year labels in Linked Fee Rules', () => {
      assert.throws(
        () => assertUniqueFeeHeadNames([
          { id: 'fh-a', fiscalYear: '2083/84', name: 'शुल्क १', status: 'ACTIVE' },
          { id: 'fh-b', fiscalYear: '2083/84', name: 'शुल्क 1', status: 'ACTIVE' },
        ]),
        /पहिले नै छ/u,
      );

      assert.throws(
        () => validateLinkedFeeRules({
          enabled: true,
          rules: [
            { id: 'l1', fiscalYear: '2083/84', sourceFeeHeadId: 'fh-1', linkedFeeHeadId: 'fh-2', active: true, oncePerFiscalYear: false },
            { id: 'l2', fiscalYear: '२०८३/८४', sourceFeeHeadId: 'fh-1', linkedFeeHeadId: 'fh-2', active: true, oncePerFiscalYear: true },
          ],
        }),
        /दोहोरिएको छ/u,
      );
    });

    test('renders compact FeeHeadManager with heading year selector, +-only add button, inline add support, and optimistic save without mutating existing displayOrder', () => {
      const ruleConfigSource = readWorkspaceFile('features', 'billing-rules', 'hooks', 'useBillingRuleConfig.ts');
      const rulesHookSource = readWorkspaceFile('features', 'billing-rules', 'hooks', 'useBillingRules.ts');
      const managerSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadManager.tsx');

      assert.ok(ruleConfigSource.includes('maxDisplayOrder'), 'addFeeHead should compute maxDisplayOrder instead of rewriting all existing fee heads');
      assert.ok(!ruleConfigSource.includes('orderedFeeHeads.map((item, index) => ({'), 'addFeeHead must not reassign displayOrder for unchanged items');

      assert.ok(rulesHookSource.includes('onMutate: async ({ nextConfig }) =>'), 'useBillingRules should optimistically update config on save');
      assert.ok(rulesHookSource.includes('onError: (_error, _variables, context) =>'), 'useBillingRules should roll back optimistic config on error');
      assert.ok(rulesHookSource.includes("predicate: (query) => query.queryKey[1] !== 'config'"), 'useBillingRules should avoid redundant full config refetch after save');

      assert.ok(managerSource.includes('aria-label="शुल्क शीर्षक आर्थिक वर्ष छान्नुहोस्"'), 'FeeHeadManager should include heading fiscal year selector');
      assert.ok(managerSource.includes('orderedFeeHeads.length'), 'FeeHeadManager heading should display filtered fee-head count');
      assert.ok(managerSource.includes('max-h-40 overflow-y-auto'), 'FeeHeadManager list should be bounded in a compact scrollable area');
      assert.ok(managerSource.includes('isAddingInline'), 'FeeHeadManager should support inline same-row fee head creation');

      const html = renderComponentHtml(
        createElement(FeeHeadManager, {
          feeHeads: [
            { id: 'fh-1', name: 'सदस्यता शुल्क', fiscalYear: '2083/84', status: 'ACTIVE', displayOrder: 0 },
            { id: 'fh-2', name: 'पुरानो शुल्क', fiscalYear: '2082/83', status: 'ACTIVE', displayOrder: 1 },
          ],
          fiscalYears: [
            { id: '2083/84', name: '2083/84', startDate: '2026-07-17', endDate: '2027-07-16', status: 'ACTIVE', isDefault: true },
            { id: '2082/83', name: '2082/83', startDate: '2025-07-17', endDate: '2026-07-16', status: 'ACTIVE' },
          ],
          fiscalYear: '2083/84',
          rules: [],
          onCreate: () => {},
          onUpdate: () => {},
          onReorder: () => {},
          isSaving: false,
        }),
      );

      assertContainsText(html, 'शुल्क शीर्षक');
      assertContainsText(html, '(1)');
      assertContainsText(html, 'सदस्यता शुल्क');
      assertExcludesText(html, 'पुरानो शुल्क');
      assertContainsText(html, 'aria-label="शुल्क शीर्षक थप्नुहोस्"');
      assertExcludesText(html, '>थप्नुहोस्<');
      assertContainsText(html, 'max-h-40 overflow-y-auto');
    });

    test('parses, serializes, validates, and wires meetingDocument backend upload and preview in billing rules', async () => {
      const sampleFileRef = {
        id: 77,
        storedName: '179679-meeting-minutes.pdf',
        url: '/files/179679-meeting-minutes.pdf',
      };

      // 1. Schema validation
      const baseRule = {
        id: 'rule-doc-1',
        feeHeadId: 'fh-1',
        fiscalYear: '2083/84',
        billingEntityId: 'ent-1',
        scope: 'COMMON' as const,
        vehicleCategoryId: null,
        frequency: 'ONE_TIME' as const,
        period: null,
        validity: 'SAME_DAY' as const,
        amount: 500,
        status: 'ACTIVE' as const,
      };
      assert.equal(billingRuleSchema.safeParse({ ...baseRule, meetingDocument: sampleFileRef }).success, true);
      assert.equal(
        billingRuleSchema.safeParse({ ...baseRule, meetingDocument: { id: 0, storedName: '', url: '' } }).success,
        false,
      );

      // 2. mapBillingRuleResource parses both camelCase meetingDocument and snake_case meeting_document
      const mappedCamel = mapBillingRuleResource({
        id: 'rule-doc-1',
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          feeHead: { id: 'fh-1', name: 'दर्ता शुल्क', status: 'ACTIVE' },
          fiscalYear: { id: '2083/84', name: '2083/84', status: 'ACTIVE' },
          billingEntityId: 'ent-1',
          scope: 'COMMON',
          vehicleCategoryId: null,
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
          amount: 500,
          status: 'ACTIVE',
          meetingDocument: sampleFileRef,
        },
      });
      assert.deepEqual(mappedCamel.config.rules[0]?.meetingDocument, sampleFileRef);

      const mappedSnake = mapBillingRuleResource({
        id: 'rule-doc-2',
        resource_name: 'BillingRuleResource',
        inner_content: {
          resourceType: 'BILLING_RULE',
          feeHead: { id: 'fh-1', name: 'दर्ता शुल्क', status: 'ACTIVE' },
          fiscalYear: { id: '2083/84', name: '2083/84', status: 'ACTIVE' },
          billingEntityId: 'ent-1',
          scope: 'COMMON',
          vehicleCategoryId: null,
          frequency: 'ONE_TIME',
          period: null,
          validity: 'SAME_DAY',
          amount: 500,
          status: 'ACTIVE',
          meeting_document: sampleFileRef,
        },
      });
      assert.deepEqual(mappedSnake.config.rules[0]?.meetingDocument, sampleFileRef);

      // 3. createBillingRuleResource & updateBillingRuleResource serialize meetingDocument cleanly
      const postedPayloads: Array<Record<string, unknown>> = [];
      const putPayloads: Array<Record<string, unknown>> = [];
      apiClient.post = (async <T>(_endpoint: string, body?: unknown): Promise<T> => {
        postedPayloads.push((body ?? {}) as Record<string, unknown>);
        return { id: '960', resource_name: 'BillingRuleResource', ...((body ?? {}) as object) } as T;
      }) as typeof apiClient.post;
      apiClient.put = (async <T>(_endpoint: string, body?: unknown): Promise<T> => {
        putPayloads.push((body ?? {}) as Record<string, unknown>);
        return { id: '960', resource_name: 'BillingRuleResource', ...((body ?? {}) as object) } as T;
      }) as typeof apiClient.put;

      const testConfig: BillingRuleConfig = {
        version: 1,
        feeHeads: [{ id: 'fh-1', name: 'दर्ता शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' }],
        fiscalYears: [{ id: '2083/84', name: '2083/84', startDate: '2026-07-17', endDate: '2027-07-16', status: 'ACTIVE' }],
        rules: [],
      };
      await createBillingRuleResource(testConfig, { ...baseRule, meetingDocument: sampleFileRef });
      assert.deepEqual(
        (postedPayloads[0]?.inner_content as Record<string, unknown>)?.meetingDocument,
        sampleFileRef,
      );

      await updateBillingRuleResource('960', testConfig, { ...baseRule, meetingDocument: undefined });
      assert.equal(
        'meetingDocument' in ((putPayloads[0]?.inner_content as Record<string, unknown>) ?? {}),
        false,
        'removing meetingDocument should omit it from inner_content on update',
      );

      // 4. UI wiring & no offline/disabled upload blocker
      const formSource = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRuleForm.tsx');
      const matrixSource = readWorkspaceFile('features', 'billing-rules', 'components', 'VehicleTypeRuleMatrix.tsx');
      const detailsSource = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRuleDetailsDialog.tsx');

      for (const [name, source] of [
        ['BillingRuleForm', formSource],
        ['VehicleTypeRuleMatrix', matrixSource],
      ] as const) {
        assert.ok(source.includes('<FileUploader'), `${name} must use FileUploader for backend upload & inline preview`);
        assert.ok(source.includes('.jpg') && source.includes('.jpeg') && source.includes('.pdf'), `${name} must accept JPG, JPEG, and PDF`);
        assert.equal(source.includes('अपलोड सुविधा उपलब्ध नभएकाले'), false, `${name} must not block uploads`);
        assert.equal(source.includes('meetingDocumentUnavailable'), false, `${name} must not use unavailable error`);
      }
      assert.ok(detailsSource.includes('<FilePreviewList'), 'BillingRuleDetailsDialog must render inline FilePreviewList for meetingDocument');

      const detailsHtml = renderComponentHtml(
        createElement(BillingRuleDetailsDialog, {
          open: false,
          onOpenChange: () => {},
          rule: { ...baseRule, meetingDocument: sampleFileRef },
          feeHeads: testConfig.feeHeads,
          fiscalYears: testConfig.fiscalYears,
          billingEntities: [],
        }),
      );
      assert.equal(typeof detailsHtml, 'string');
    });

    test('places newly added Common rule fee heads last and newly added Vehicle Type rule fee heads on top while preserving configured FeeHeadManager order', () => {
      const feeHeads = [
        { id: 'fh-1', name: 'सदस्यता शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 1 },
        { id: 'fh-unruled-common', name: 'नयाँ सामान्य शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 2 },
        { id: 'fh-2', name: 'विलम्ब शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 3 },
        { id: 'fh-unruled-vehicle', name: 'नयाँ सवारी शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const },
        { id: 'fh-other-year', name: 'अर्को वर्ष शुल्क', fiscalYear: '2082/83', status: 'ACTIVE' as const, displayOrder: 0 },
      ];
      const baseRuleFields = {
        fiscalYear: '2083/84',
        billingEntityId: 'be-1',
        frequency: 'ONE_TIME' as const,
        period: null,
        validity: 'SAME_DAY' as const,
        status: 'ACTIVE' as const,
      };
      const previousRules: BillingRule[] = [
        { ...baseRuleFields, id: 'r-1', feeHeadId: 'fh-1', scope: 'COMMON', vehicleCategoryId: null, amount: 1000 },
        { ...baseRuleFields, id: 'r-2', feeHeadId: 'fh-2', scope: 'VEHICLE_TYPE', vehicleCategoryId: 'vc-1', amount: 500 },
      ];
      const billingEntities = [
        {
          id: 'be-1',
          entity: 'Narayani Sangh',
          registrationNumber: '1',
          panNumber: '1',
          contactPerson: 'Admin',
          email: 'info@example.com',
          phoneNumber: '9800000001',
          hotlineNumber: '',
          website: '',
          address: 'Hetauda',
          status: 'ACTIVE' as const,
          isDefault: true,
        },
      ];
      const summarizeItems = (allFeeHeads: FeeHead[], allRules: BillingRule[]) => (
        computeWorkspaceBillingSummary({
          vehicle: {
            id: 'v-1',
            tqmsVehicleId: '101',
            tqmsVehicleTypeId: 'vt-1',
            vehicleNumber: 'NA-1-KHA-1001',
            vehicleType: 'Truck',
            ownerName: 'Ram',
            phone: '9800000001',
            smsPhone: '9800000001',
            ownerAddress: 'Hetauda',
            branch: 'Main',
            fiscalYear: '2083/84',
            billingDate: '2026-12-24',
            periodStart: '2026-12-24',
            periodEnd: '2026-12-24',
            billingMonths: 1,
            company: '',
            companyShare: '',
            rate: '',
            rateDate: '',
            previousPeriod: '',
            remainingPeriod: '',
            resourceContent: {},
          },
          mappedCategoryId: 'vc-1',
          fiscalYear: '2083/84',
          billingMonths: 1,
          discount: 0,
          billingDetails: null,
          allFeeHeads,
          allRules,
          billingEntities,
          manualItems: [],
          itemOverrides: {},
          selectedItemIds: new Set(),
          suppressedLinkedItemIds: new Set(),
          existingBills: [],
          linkedFeeRuleSettings: null,
          vatSettings: null,
          isLoadingRules: false,
          isLoadingLinkedFeeRules: false,
          linkedFeeRulesError: null,
          isLoadingVatSettings: false,
          vatSettingsError: null,
          isCheckingBlacklist: false,
          blacklistError: null,
          isBlacklisted: false,
        }).items.map((item) => item.feeHeadId)
      );

      // 1. Adding a new COMMON rule moves fh-unruled-common to the last position (displayOrder 4)
      const rulesWithCommon: BillingRule[] = [
        ...previousRules,
        { ...baseRuleFields, id: 'r-3', feeHeadId: 'fh-unruled-common', scope: 'COMMON', vehicleCategoryId: null, amount: 250 },
      ];
      const afterCommonAdd = appendNewRuleFeeHeadsToDisplayOrder(
        feeHeads,
        previousRules,
        rulesWithCommon,
      );
      assert.deepEqual(
        sortFeeHeadsByDisplayOrder(afterCommonAdd).filter((fh) => fh.fiscalYear === '2083/84').map((fh) => fh.id),
        ['fh-1', 'fh-2', 'fh-unruled-common', 'fh-unruled-vehicle'],
      );
      assert.equal(afterCommonAdd.find((fh) => fh.id === 'fh-unruled-common')?.displayOrder, 4);
      assert.deepEqual(
        summarizeItems(afterCommonAdd, rulesWithCommon),
        ['fh-1', 'fh-2', 'fh-unruled-common'],
      );

      // 2. Adding a new VEHICLE_TYPE rule places fh-unruled-vehicle on top (displayOrder 0) without shifting existing orders >= 1
      const allRules: BillingRule[] = [
        ...rulesWithCommon,
        { ...baseRuleFields, id: 'r-4', feeHeadId: 'fh-unruled-vehicle', scope: 'VEHICLE_TYPE', vehicleCategoryId: 'vc-1', amount: 300 },
      ];
      const afterVehicleAdd = appendNewRuleFeeHeadsToDisplayOrder(
        afterCommonAdd,
        rulesWithCommon,
        allRules,
      );
      assert.deepEqual(
        sortFeeHeadsByDisplayOrder(afterVehicleAdd).filter((fh) => fh.fiscalYear === '2083/84').map((fh) => fh.id),
        ['fh-unruled-vehicle', 'fh-1', 'fh-2', 'fh-unruled-common'],
      );
      assert.equal(afterVehicleAdd.find((fh) => fh.id === 'fh-unruled-vehicle')?.displayOrder, 0);
      assert.equal(afterVehicleAdd.find((fh) => fh.id === 'fh-1')?.displayOrder, 1);
      assert.equal(afterVehicleAdd.find((fh) => fh.id === 'fh-2')?.displayOrder, 3);
      assert.equal(afterVehicleAdd.find((fh) => fh.id === 'fh-unruled-common')?.displayOrder, 4);
      assert.equal(afterVehicleAdd.find((fh) => fh.id === 'fh-other-year')?.displayOrder, 0);
      assert.deepEqual(
        summarizeItems(afterVehicleAdd, allRules),
        ['fh-unruled-vehicle', 'fh-1', 'fh-2', 'fh-unruled-common'],
      );

      // 3. Adding another new VEHICLE_TYPE rule when minOrder === 0 keeps all orders >= 0 and bumps only the colliding prefix
      const withSecondVehicleHead = [
        ...afterVehicleAdd,
        { id: 'fh-vehicle-2', name: 'नयाँ सवारी शुल्क २', fiscalYear: '2083/84', status: 'ACTIVE' as const },
      ];
      const withSecondVehicleRule: BillingRule[] = [
        ...allRules,
        { ...baseRuleFields, id: 'r-5', feeHeadId: 'fh-vehicle-2', scope: 'VEHICLE_TYPE', vehicleCategoryId: 'vc-1', amount: 450 },
      ];
      const afterSecondVehicleAdd = appendNewRuleFeeHeadsToDisplayOrder(
        withSecondVehicleHead,
        allRules,
        withSecondVehicleRule,
      );
      assert.equal(afterSecondVehicleAdd.find((fh) => fh.id === 'fh-vehicle-2')?.displayOrder, 0);
      assert.equal(afterSecondVehicleAdd.find((fh) => fh.id === 'fh-unruled-vehicle')?.displayOrder, 1);
      assert.equal(afterSecondVehicleAdd.find((fh) => fh.id === 'fh-1')?.displayOrder, 2);
      assert.equal(afterSecondVehicleAdd.find((fh) => fh.id === 'fh-2')?.displayOrder, 3);
      assert.equal(afterSecondVehicleAdd.find((fh) => fh.id === 'fh-unruled-common')?.displayOrder, 4);
      assert.equal(afterSecondVehicleAdd.find((fh) => fh.id === 'fh-other-year')?.displayOrder, 0);
      assert.ok(afterSecondVehicleAdd.every((fh) => (fh.displayOrder ?? 0) >= 0));
      assert.deepEqual(
        summarizeItems(afterSecondVehicleAdd, withSecondVehicleRule),
        ['fh-vehicle-2', 'fh-unruled-vehicle', 'fh-1', 'fh-2', 'fh-unruled-common'],
      );

      // 4. Adding a new COMMON rule when an existing ruled fee head lacks displayOrder still puts the new COMMON rule strictly last
      const withUnindexedExistingRule = appendNewRuleFeeHeadsToDisplayOrder(
        [
          { id: 'fh-existing-ordered', name: 'A', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 0 },
          { id: 'fh-existing-unindexed', name: 'B', fiscalYear: '2083/84', status: 'ACTIVE' as const },
          { id: 'fh-new-common', name: 'C', fiscalYear: '2083/84', status: 'ACTIVE' as const },
        ],
        [
          { ...baseRuleFields, id: 'ru-1', feeHeadId: 'fh-existing-ordered', scope: 'VEHICLE_TYPE', vehicleCategoryId: 'vc-1', amount: 100 },
          { ...baseRuleFields, id: 'ru-2', feeHeadId: 'fh-existing-unindexed', scope: 'COMMON', vehicleCategoryId: null, amount: 200 },
        ],
        [
          { ...baseRuleFields, id: 'ru-1', feeHeadId: 'fh-existing-ordered', scope: 'VEHICLE_TYPE', vehicleCategoryId: 'vc-1', amount: 100 },
          { ...baseRuleFields, id: 'ru-2', feeHeadId: 'fh-existing-unindexed', scope: 'COMMON', vehicleCategoryId: null, amount: 200 },
          { ...baseRuleFields, id: 'ru-3', feeHeadId: 'fh-new-common', scope: 'COMMON', vehicleCategoryId: null, amount: 300 },
        ],
      );
      assert.deepEqual(
        sortFeeHeadsByDisplayOrder(withUnindexedExistingRule).map((fh) => fh.id),
        ['fh-existing-ordered', 'fh-existing-unindexed', 'fh-new-common'],
      );

      // 5. Once reordered in FeeHeadManager, rule edits and adding another category rate to an existing VEHICLE_TYPE head preserve custom displayOrder
      const reorderedInManager = afterSecondVehicleAdd.map((fh) => (
        fh.id === 'fh-unruled-common' ? { ...fh, displayOrder: 0 } :
        fh.id === 'fh-vehicle-2' ? { ...fh, displayOrder: 1 } :
        fh.id === 'fh-unruled-vehicle' ? { ...fh, displayOrder: 2 } :
        fh.id === 'fh-1' ? { ...fh, displayOrder: 3 } :
        fh.id === 'fh-2' ? { ...fh, displayOrder: 4 } :
        fh
      ));
      const preserved = appendNewRuleFeeHeadsToDisplayOrder(
        reorderedInManager,
        withSecondVehicleRule,
        [
          ...withSecondVehicleRule.map((rule) => (rule.id === 'r-3' ? { ...rule, amount: 400 } : rule)),
          { ...baseRuleFields, id: 'r-6', feeHeadId: 'fh-unruled-vehicle', scope: 'VEHICLE_TYPE', vehicleCategoryId: 'vc-2', amount: 600 },
        ],
      );
      assert.deepEqual(
        sortFeeHeadsByDisplayOrder(preserved).filter((fh) => fh.fiscalYear === '2083/84').map((fh) => fh.id),
        ['fh-unruled-common', 'fh-vehicle-2', 'fh-unruled-vehicle', 'fh-1', 'fh-2'],
      );
    });

    test('retains active editing rule across optimistic deletion/redirect and decodes encoded edit IDs', () => {
      const ruleA: BillingRule = {
        id: 'rule/205',
        feeHeadId: 'fh-158',
        fiscalYear: '2083/84',
        billingEntityId: 'be-10',
        scope: 'VEHICLE_TYPE',
        vehicleCategoryId: 'vc-10',
        frequency: 'PERIODIC',
        period: 'MONTH',
        validity: 'SAME_DAY',
        amount: 5000,
        status: 'ACTIVE',
      };
      const ruleB: BillingRule = {
        ...ruleA,
        id: 'rule-206',
        feeHeadId: 'fh-160',
      };

      assert.equal(decodeEditRuleId('rule%2F205'), 'rule/205');
      assert.equal(decodeEditRuleId('%E0%A4%'), '%E0%A4%');

      const liveMatch = resolveActiveEditingRule({
        editRuleId: 'rule%2F205',
        rules: [ruleA, ruleB],
        retainedRule: null,
      });
      assert.equal(liveMatch.normalizedEditRuleId, 'rule/205');
      assert.equal(liveMatch.liveEditingRule?.id, 'rule/205');
      assert.equal(liveMatch.editingRule?.id, 'rule/205');

      const retainedFallback = resolveActiveEditingRule({
        editRuleId: 'rule%2F205',
        rules: [ruleB],
        retainedRule: { editRuleId: 'rule/205', rule: ruleA },
      });
      assert.equal(retainedFallback.liveEditingRule, null);
      assert.equal(retainedFallback.editingRule?.id, 'rule/205');

      const genuinelyMissing = resolveActiveEditingRule({
        editRuleId: 'missing-id',
        rules: [ruleB],
        retainedRule: { editRuleId: 'rule/205', rule: ruleA },
      });
      assert.equal(genuinelyMissing.liveEditingRule, null);
      assert.equal(genuinelyMissing.editingRule, null);
    });

    test('reuses sourceRuleId on in-place vehicle rule fee-head changes without ID collisions', () => {
      const ruleA: BillingRule = {
        id: '205',
        feeHeadId: 'fh-a',
        fiscalYear: '2083/84',
        billingEntityId: 'be-10',
        scope: 'VEHICLE_TYPE',
        vehicleCategoryId: 'vc-10',
        frequency: 'PERIODIC',
        period: 'MONTH',
        validity: 'SAME_DAY',
        amount: 5000,
        status: 'ACTIVE',
      };
      const ruleB: BillingRule = {
        ...ruleA,
        id: '206',
        feeHeadId: 'fh-b',
      };
      let nextGenerated = 0;
      const createId = () => `gen-${++nextGenerated}`;

      // 1. Changing single column fee head reuses sourceRuleId (PUT instead of POST+DELETE)
      const inPlace = resolveVehicleMatrixRuleIds({
        rows: [{ id: 'r1', vehicleCategoryId: 'vc-10' }],
        columns: [{ id: 'c1', feeHeadId: 'fh-c', sourceRuleId: '205' }],
        initialRule: ruleA,
        allYearRules: [ruleA],
        yearRules: [ruleA],
        createId,
      });
      assert.equal(inPlace.get('r1::c1'), '205');
      assert.equal(nextGenerated, 0);

      // 2. Column 0 switches A -> C while Column 1 selects A: Column 1 keeps '205', Column 0 gets a new ID
      const noCollision = resolveVehicleMatrixRuleIds({
        rows: [{ id: 'r1', vehicleCategoryId: 'vc-10' }],
        columns: [
          { id: 'c1', feeHeadId: 'fh-c', sourceRuleId: '205' },
          { id: 'c2', feeHeadId: 'fh-a', sourceRuleId: '206' },
        ],
        initialRule: ruleA,
        allYearRules: [ruleA, ruleB],
        yearRules: [ruleA, ruleB],
        createId,
      });
      assert.equal(noCollision.get('r1::c2'), '205');
      assert.equal(noCollision.get('r1::c1'), 'gen-1');

      // 3. Adding a second row or changing vehicle category/year allocates new IDs
      const newCategoryAndRow = resolveVehicleMatrixRuleIds({
        rows: [
          { id: 'r1', vehicleCategoryId: 'vc-99' },
          { id: 'r2', vehicleCategoryId: 'vc-10' },
        ],
        columns: [{ id: 'c1', feeHeadId: 'fh-c', sourceRuleId: '205' }],
        initialRule: ruleA,
        allYearRules: [ruleA],
        yearRules: [ruleA],
        createId,
      });
      assert.equal(newCategoryAndRow.get('r1::c1'), 'gen-2');
      assert.equal(newCategoryAndRow.get('r2::c1'), '205');

      const changedYear = resolveVehicleMatrixRuleIds({
        rows: [{ id: 'r1', vehicleCategoryId: 'vc-10' }],
        columns: [{ id: 'c1', feeHeadId: 'fh-c', sourceRuleId: '205' }],
        initialRule: ruleA,
        allYearRules: [],
        yearRules: [],
        createId,
      });
      assert.equal(changedYear.get('r1::c1'), 'gen-3');
    });

    test('wires loadError, retainedEditingRule, isClosingEditRoute, and matrix rule-ID resolution in billing rule editor', () => {
      const pageSource = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRulesPage.tsx');
      const matrixSource = readWorkspaceFile('features', 'billing-rules', 'components', 'VehicleTypeRuleMatrix.tsx');
      const hookSource = readWorkspaceFile('features', 'billing-rules', 'hooks', 'useBillingRules.ts');
      const configHookSource = readWorkspaceFile('features', 'billing-rules', 'hooks', 'useBillingRuleConfig.ts');

      assert.ok(hookSource.includes('loadError,'));
      assert.ok(configHookSource.includes('loadError,'));
      assert.ok(pageSource.includes('loadError'));
      assert.ok(pageSource.includes('retainedEditingRule'));
      assert.ok(pageSource.includes('isClosingEditRoute'));
      assert.ok(pageSource.includes('resolveActiveEditingRule'));
      assert.ok(matrixSource.includes('resolveVehicleMatrixRuleIds'));
    });

    test('orders Common Rules by feeHead displayOrder by default (#8), filters inactive entities in rule forms (#17), and guards fee-head double submit (#67)', () => {
      const feeHeads = [
        { id: 'fh-1', name: 'सदस्यता शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 1 },
        { id: 'fh-2', name: 'हितकोष शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 2 },
        { id: 'fh-new', name: 'अतिरिक्त शुल्क', fiscalYear: '2083/84', status: 'ACTIVE' as const, displayOrder: 6 },
      ];
      const rules: BillingRule[] = [
        { id: 'r-new', feeHeadId: 'fh-new', fiscalYear: '2083/84', billingEntityId: 'be-1', scope: 'COMMON', vehicleCategoryId: null, frequency: 'ONE_TIME', period: null, validity: 'SAME_DAY', amount: 100, status: 'ACTIVE' },
        { id: 'r-2', feeHeadId: 'fh-2', fiscalYear: '2083/84', billingEntityId: 'be-1', scope: 'COMMON', vehicleCategoryId: null, frequency: 'ONE_TIME', period: null, validity: 'SAME_DAY', amount: 200, status: 'ACTIVE' },
        { id: 'r-1', feeHeadId: 'fh-1', fiscalYear: '2083/84', billingEntityId: 'be-1', scope: 'COMMON', vehicleCategoryId: null, frequency: 'ONE_TIME', period: null, validity: 'SAME_DAY', amount: 300, status: 'ACTIVE' },
      ];
      const cfg: BillingRuleConfig = { version: 1, feeHeads, fiscalYears: [], rules };

      // Default unsorted view (direction: null) follows displayOrder so fh-new (displayOrder 6) is last, not first alphabetically
      const defaultSorted = sortBillingRules(rules, cfg, { column: 'feeHead', direction: null });
      assert.deepEqual(defaultSorted.map((r) => r.feeHeadId), ['fh-1', 'fh-2', 'fh-new']);

      const pageSource = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRulesPage.tsx');
      const formSource = readWorkspaceFile('features', 'billing-rules', 'components', 'BillingRuleForm.tsx');
      const matrixSource = readWorkspaceFile('features', 'billing-rules', 'components', 'VehicleTypeRuleMatrix.tsx');
      const feeHeadMgrSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadManager.tsx');
      const feeHeadDlgSource = readWorkspaceFile('features', 'billing-rules', 'components', 'configuration', 'FeeHeadDialog.tsx');

      assert.ok(pageSource.includes("useState<'asc' | 'desc' | null>(null)"));
      assert.ok(formSource.includes("billingEntities.filter((entity) => entity.status === 'ACTIVE')"));
      assert.ok(matrixSource.includes("billingEntities.filter((entity) => entity.status === 'ACTIVE')"));
      assert.ok(feeHeadMgrSource.includes('isSubmittingInline'));
      assert.ok(feeHeadMgrSource.includes('!inlineSubmitting && inlineDuplicateFeeHead'));
      assert.ok(feeHeadDlgSource.includes('!busy && duplicateFeeHead'));
    });
  });
});
