import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
	getCoveredLinkedFeeHeadIds,
	resolveLinkedBillingRuleIds,
} from '@/features/billing/utils/resolve-linked-billing-rules';
import type { BillingRule } from '@/features/billing-rules/model/types';
import type { LinkedFeeRulesSettings } from '@/features/settings/api/linked-fee-rules.api';

const rules: BillingRule[] = [
	{
		id: 'rule-a',
		feeHeadId: 'fee-a',
		fiscalYear: 'year-1',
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
		id: 'rule-b',
		feeHeadId: 'fee-b',
		fiscalYear: 'year-1',
		billingEntityId: null,
		scope: 'COMMON',
		vehicleCategoryId: null,
		frequency: 'ONE_TIME',
		period: null,
		validity: 'SAME_DAY',
		amount: 200,
		status: 'ACTIVE',
	},
	{
		id: 'rule-c',
		feeHeadId: 'fee-c',
		fiscalYear: 'year-1',
		billingEntityId: null,
		scope: 'COMMON',
		vehicleCategoryId: null,
		frequency: 'ONE_TIME',
		period: null,
		validity: 'SAME_DAY',
		amount: 300,
		status: 'ACTIVE',
	},
];

function resolve(settings: LinkedFeeRulesSettings, coveredFeeHeadIds = new Set<string>()) {
	return resolveLinkedBillingRuleIds({
		settings,
		fiscalYear: 'year-1',
		rules,
		selectedRuleIds: new Set(['rule-a']),
		coveredFeeHeadIds,
		suppressedRuleIds: new Set(),
	});
}

test('cascades linked fees even when downstream rules are saved first', () => {
	const result = resolve({
		enabled: true,
		rules: [
			{ id: 'link-b-c', fiscalYear: 'year-1', sourceFeeHeadId: 'fee-b', linkedFeeHeadId: 'fee-c', active: true, oncePerFiscalYear: false },
			{ id: 'link-a-b', fiscalYear: 'year-1', sourceFeeHeadId: 'fee-a', linkedFeeHeadId: 'fee-b', active: true, oncePerFiscalYear: false },
		],
	});

	assert.deepEqual([...result.selectedRuleIds].sort(), ['rule-a', 'rule-b', 'rule-c']);
	assert.deepEqual([...result.autoLinkedRuleIds].sort(), ['rule-b', 'rule-c']);
});

test('does not cascade past a linked fee already covered this fiscal year', () => {
	const result = resolve({
		enabled: true,
		rules: [
			{ id: 'link-a-b', fiscalYear: 'year-1', sourceFeeHeadId: 'fee-a', linkedFeeHeadId: 'fee-b', active: true, oncePerFiscalYear: true },
			{ id: 'link-b-c', fiscalYear: 'year-1', sourceFeeHeadId: 'fee-b', linkedFeeHeadId: 'fee-c', active: true, oncePerFiscalYear: false },
		],
	}, new Set(['fee-b']));

	assert.deepEqual([...result.selectedRuleIds], ['rule-a']);
	assert.deepEqual([...result.autoLinkedRuleIds], []);
});

test('finds covered fees by the persisted TQMS vehicle ID and the selected fiscal year', () => {
	const coveredFeeHeadIds = getCoveredLinkedFeeHeadIds([
		{
			status: 'PAID',
			bill: {
				content: {
					vehicle: { id: 'tqms-vehicle-1' },
					fiscalYear: 'year-1',
					items: [{ feeHeadId: 'fee-b' }],
				},
			},
		},
		{
			status: 'PENDING',
			bill: {
				content: {
					vehicle: { id: 'tqms-vehicle-1' },
					fiscalYear: 'year-1',
					items: [{ feeHeadId: 'fee-c' }],
				},
			},
		},
		{
			status: 'PAID',
			bill: {
				content: {
					vehicle: { id: 'different-vehicle' },
					fiscalYear: 'year-1',
					items: [{ feeHeadId: 'fee-c' }],
				},
			},
		},
		{
			status: 'PAID',
			bill: {
				content: {
					vehicle: { id: 'tqms-vehicle-1' },
					fiscalYear: 'year-2',
					items: [{ feeHeadId: 'fee-c' }],
				},
			},
		},
	], 'tqms-vehicle-1', 'year-1');

	assert.deepEqual([...coveredFeeHeadIds], ['fee-b']);
});

test('normalizes fiscalYear across hyphen, slash, and Nepali numeral formats in linked fee coverage and billing summary', async () => {
	const { computeWorkspaceBillingSummary } = await import('@/features/billing/utils/compute-workspace-billing-summary');
	const covered = getCoveredLinkedFeeHeadIds([
		{
			status: 'PAID',
			bill: {
				content: {
					vehicle: { id: 'tqms-1' },
					fiscalYear: '2082-83',
					fiscalYearName: '२०८२/८३',
					items: [{ feeHeadId: 'fee-b' }],
				},
			},
		},
	], 'tqms-1', '2082/83');
	assert.deepEqual([...covered], ['fee-b']);

	const summary = computeWorkspaceBillingSummary({
		vehicle: {
			id: 'v-1',
			tqmsVehicleId: 'tqms-1',
			tqmsVehicleTypeId: '1',
			vehicleNumber: 'BA-1-KA-1111',
			vehicleType: 'Truck',
			ownerName: 'Owner',
			phone: '9800000000',
			smsPhone: '9800000000',
			ownerAddress: 'Hetauda',
			branch: 'Main',
			fiscalYear: '2082/83',
			billingDate: '2025-08-01',
			periodStart: '2025-08-01',
			periodEnd: '2025-08-31',
			billingMonths: 1,
			company: '',
			companyShare: '',
			rate: '',
			rateDate: '',
			previousPeriod: '',
			remainingPeriod: '',
			resourceContent: {},
		},
		mappedCategoryId: 'cat-1',
		fiscalYear: '2082/83',
		billingMonths: 1,
		discount: 0,
		billingDetails: null,
		allFeeHeads: [
			{ id: 'fee-a', fiscalYear: '2082-83', name: 'Source Fee', status: 'ACTIVE', displayOrder: 0 },
			{ id: 'fee-b', fiscalYear: '२०८२/८३', name: 'Linked Fee', status: 'ACTIVE', displayOrder: 1 },
		],
		allRules: [
			{
				id: 'rule-a',
				feeHeadId: 'fee-a',
				fiscalYear: '2082-83',
				billingEntityId: 'e-1',
				scope: 'COMMON',
				vehicleCategoryId: null,
				frequency: 'PERIODIC',
				period: 'MONTH',
				validity: 'END_OF_MONTH',
				amount: 1000,
				status: 'ACTIVE',
			},
			{
				id: 'rule-b',
				feeHeadId: 'fee-b',
				fiscalYear: '२०८२/८३',
				billingEntityId: 'e-1',
				scope: 'COMMON',
				vehicleCategoryId: null,
				frequency: 'ONE_TIME',
				period: null,
				validity: 'SAME_DAY',
				amount: 500,
				status: 'ACTIVE',
			},
		],
		billingEntities: [],
		manualItems: [],
		itemOverrides: {},
		selectedItemIds: new Set(['rule-a']),
		suppressedLinkedItemIds: new Set(),
		existingBills: [],
		linkedFeeRuleSettings: {
			enabled: true,
			rules: [
				{
					id: 'link-1',
					fiscalYear: '2082-83',
					sourceFeeHeadId: 'fee-a',
					linkedFeeHeadId: 'fee-b',
					active: true,
					oncePerFiscalYear: false,
				},
			],
		},
		vatSettings: null,
		isLoadingRules: false,
		isLoadingLinkedFeeRules: false,
		linkedFeeRulesError: null,
		isLoadingVatSettings: false,
		vatSettingsError: null,
		isCheckingBlacklist: false,
		blacklistError: null,
		isBlacklisted: false,
	});

	assert.equal(summary.selectedLinkedItemIds.has('rule-b'), true);
	assert.equal(summary.autoLinkedItemIds.has('rule-b'), true);
	assert.equal(summary.defaultPeriodEndStrategy, 'END_OF_MONTH');
});
