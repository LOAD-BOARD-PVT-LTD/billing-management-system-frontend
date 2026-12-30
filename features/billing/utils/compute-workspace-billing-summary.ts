import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BillingRule, FeeHead } from '@/features/billing-rules/model/types';
import { normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import type { BillDetails } from '@/features/billing/model/bill.types';
import type { BillingLine, BillingVehicle } from '@/features/billing/model/types';
import { getBillValidationMessages } from '@/features/billing/utils/bill-validation';
import {
  buildFeeHeadBillingItems,
  calculateBillingRuleAmount,
} from '@/features/billing/utils/build-fee-head-billing-items';
import {
  getCoveredLinkedFeeHeadIds,
  resolveLinkedBillingRuleIds,
} from '@/features/billing/utils/resolve-linked-billing-rules';
import { getVehicleApplicableBillingRules } from '@/features/billing/utils/vehicle-applicable-billing-rules';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { LinkedFeeRulesSettings } from '@/features/settings/api/linked-fee-rules.api';
import type { VatSettings } from '@/features/settings/api/vat-settings.api';
import {
  resolveEffectiveReceiptPeriodEndStrategy,
  shouldEnforceFiscalYearEndPeriodToBs,
  type ReceiptPeriodEndStrategy,
} from '@/lib/receipts/period';
import { calculateConfiguredVat } from '@/lib/receipts/vat-apply-rule';

export interface WorkspaceBillingSummaryInput {
  vehicle: BillingVehicle;
  mappedCategoryId: string;
  fiscalYear: string;
  billingMonths: number;
  discount: number;
  billingDetails: BillDetails | null;
  allFeeHeads: readonly FeeHead[];
  allRules: readonly BillingRule[];
  billingEntities: readonly BillingEntityRecord[];
  manualItems: readonly BillingLine[];
  itemOverrides: Record<string, Partial<BillingLine>>;
  selectedItemIds: ReadonlySet<string>;
  suppressedLinkedItemIds: ReadonlySet<string>;
  existingBills: readonly ReceiptRecord[];
  linkedFeeRuleSettings: LinkedFeeRulesSettings | null | undefined;
  vatSettings: VatSettings | null | undefined;
  isLoadingRules: boolean;
  isLoadingLinkedFeeRules: boolean;
  linkedFeeRulesError: string | null;
  isLoadingVatSettings: boolean;
  vatSettingsError: string | null;
  isCheckingBlacklist: boolean;
  blacklistError: string | null;
  isBlacklisted: boolean;
  activeSanghBranch?: string | null;
}

export interface WorkspaceBillingSummary {
  feeHeads: FeeHead[];
  rules: BillingRule[];
  items: BillingLine[];
  includedItems: BillingLine[];
  selectedLinkedItemIds: Set<string>;
  autoLinkedItemIds: Set<string>;
  hasPeriodicBillingRule: boolean;
  hasRecurringBillingRule: boolean;
  periodBillingMonths: number;
  periodicRuleId: string | null;
  monthlyPeriodicRuleIds: Set<string>;
  availableMonthlyPeriodicRuleIds: Set<string>;
  periodEndStrategy: ReceiptPeriodEndStrategy | null;
  defaultPeriodEndStrategy: ReceiptPeriodEndStrategy | null;
  shouldLockPeriodEndToFiscalYearEnd: boolean;
  paidFiscalYearFeeHeadIds: Set<string>;
  ruleAmounts: Record<string, number>;
  subtotal: number;
  vat: ReturnType<typeof calculateConfiguredVat>;
  saveValidationMessages: string[];
}

export function computeWorkspaceBillingSummary(
  input: WorkspaceBillingSummaryInput,
): WorkspaceBillingSummary {
  const {
    vehicle,
    mappedCategoryId,
    fiscalYear,
    billingMonths,
    discount,
    billingDetails,
    allFeeHeads,
    allRules,
    billingEntities,
    manualItems,
    itemOverrides,
    selectedItemIds,
    suppressedLinkedItemIds,
    existingBills,
    linkedFeeRuleSettings,
    vatSettings,
    isLoadingRules,
    isLoadingLinkedFeeRules,
    linkedFeeRulesError,
    isLoadingVatSettings,
    vatSettingsError,
    isCheckingBlacklist,
    blacklistError,
    isBlacklisted,
    activeSanghBranch,
  } = input;

  const normalizedFiscalYear = normalizeFiscalYear(fiscalYear);
  const matchesFiscalYear = (candidate: string | null | undefined): boolean => (
    candidate === fiscalYear
    || (normalizedFiscalYear !== '' && Boolean(candidate) && normalizeFiscalYear(candidate ?? '') === normalizedFiscalYear)
  );

  const feeHeads = sortFeeHeadsByDisplayOrder(
    allFeeHeads.filter((feeHead) => (
      feeHead.status === 'ACTIVE'
      && (feeHead.fiscalYear === null || matchesFiscalYear(feeHead.fiscalYear))
    )),
  );

  const rules = getVehicleApplicableBillingRules(
    allRules as BillingRule[],
    mappedCategoryId,
  ).filter((rule) => (
    rule.status === 'ACTIVE'
    && allFeeHeads.some((feeHead) => feeHead.id === rule.feeHeadId && feeHead.status === 'ACTIVE')
    && matchesFiscalYear(rule.fiscalYear)
    && (rule.scope !== 'COMMON'
      || rule.amount !== 0
      || billingDetails?.allowManualReceiptAmountOverride === true)
  ));

  const ruleFeeHeads = feeHeads.filter((feeHead) => (
    rules.some((rule) => rule.feeHeadId === feeHead.id)
  ));

  const ruleItems = buildFeeHeadBillingItems(
    ruleFeeHeads,
    rules,
    billingEntities as BillingEntityRecord[],
    itemOverrides,
    billingMonths,
  );

  const coveredFeeHeadIds = getCoveredLinkedFeeHeadIds(
    existingBills as ReceiptRecord[],
    vehicle.tqmsVehicleId,
    fiscalYear,
    vehicle.vehicleNumber,
  );

  const { selectedRuleIds: selectedLinkedItemIds, autoLinkedRuleIds: autoLinkedItemIds } =
    resolveLinkedBillingRuleIds({
      settings: linkedFeeRuleSettings ?? null,
      fiscalYear,
      rules,
      selectedRuleIds: selectedItemIds,
      coveredFeeHeadIds,
      suppressedRuleIds: suppressedLinkedItemIds,
    });

  const items = [
    ...ruleItems,
    ...manualItems.map((item) => ({
      ...item,
      ...itemOverrides[item.id],
    })),
  ];

  const includedItems = items.filter((item) => selectedLinkedItemIds.has(item.id));

  const selectedRules = rules.filter((rule) => selectedLinkedItemIds.has(rule.id));

  const availableMonthlyPeriodicRuleIds = new Set(
    rules
      .filter((rule) => rule.frequency === 'PERIODIC' && rule.period === 'MONTH')
      .map((rule) => rule.id),
  );
  const periodicRules = selectedRules.filter((rule) => rule.frequency === 'PERIODIC');
  const monthlyPeriodicRules = periodicRules.filter((rule) => rule.period === 'MONTH');
  const hasPeriodicBillingRule = monthlyPeriodicRules.length > 0;
  const hasRecurringBillingRule = periodicRules.length > 0;
  const periodicRuleId = monthlyPeriodicRules[0]?.id ?? null;
  const monthlyPeriodicRuleIds = new Set(monthlyPeriodicRules.map((rule) => rule.id));
  const periodBillingMonths = monthlyPeriodicRules.length > 0
    ? Math.max(1, ...includedItems
      .filter((item) => item.ruleId && monthlyPeriodicRuleIds.has(item.ruleId))
      .map((item) => item.billingMonths ?? billingMonths))
    : 1;

  const periodEndStrategy: ReceiptPeriodEndStrategy | null = selectedRules.length > 0
    ? resolveEffectiveReceiptPeriodEndStrategy({
      hasFiscalYearEndStrategy: selectedRules.some((rule) => rule.validity === 'END_OF_FISCAL_YEAR'),
      recurringStrategies: periodicRules.map((rule) => (
        rule.validity === 'END_OF_MONTH'
          ? 'END_OF_MONTH'
          : rule.validity === 'END_OF_FISCAL_YEAR'
            ? 'FISCAL_YEAR_END'
            : 'MATCH_START_DAY'
      )),
    })
    : null;

  const activePeriodicRules = rules.filter((rule) => rule.frequency === 'PERIODIC');
  const defaultPeriodEndStrategy: ReceiptPeriodEndStrategy | null = rules.length > 0
    ? (
      activePeriodicRules.some((rule) => rule.validity === 'END_OF_MONTH')
        ? 'END_OF_MONTH'
        : resolveEffectiveReceiptPeriodEndStrategy({
          hasFiscalYearEndStrategy: rules.some((rule) => rule.validity === 'END_OF_FISCAL_YEAR'),
          recurringStrategies: activePeriodicRules.map((rule) => (
            rule.validity === 'END_OF_MONTH'
              ? 'END_OF_MONTH'
              : rule.validity === 'END_OF_FISCAL_YEAR'
                ? 'FISCAL_YEAR_END'
                : 'MATCH_START_DAY'
          )),
        })
    )
    : null;

  const shouldLockPeriodEndToFiscalYearEnd = selectedRules.length > 0
    && shouldEnforceFiscalYearEndPeriodToBs(
      selectedRules.map((rule) => ({
        pricingMode: rule.frequency === 'PERIODIC' ? 'MONTHLY_RECURRING' : 'ONE_TIME',
        periodEndStrategy: rule.validity === 'END_OF_FISCAL_YEAR'
          ? 'FISCAL_YEAR_END'
          : rule.validity === 'END_OF_MONTH'
            ? 'END_OF_MONTH'
            : 'MATCH_START_DAY',
      })),
    );

  const ruleAmounts = Object.fromEntries(rules.map((rule) => [
    rule.id,
    calculateBillingRuleAmount(
      rule,
      itemOverrides[rule.id]?.billingMonths ?? billingMonths,
    ),
  ]));

  const subtotal = includedItems.reduce((sum, item) => sum + Math.max(0, item.amount), 0);

  const vat = calculateConfiguredVat({
    items: includedItems,
    subtotal,
    discount,
    enabled: vatSettings?.enabled ?? false,
    rate: vatSettings?.rate ?? 0,
    billingEntityIds: vatSettings?.billingEntityIds ?? [],
  });

  const saveValidationMessages = getBillValidationMessages({
    vehicle,
    details: billingDetails,
    items: includedItems,
    activeBillingEntityIds: new Set(
      billingEntities.filter((entity) => entity.status === 'ACTIVE').map((entity) => entity.id),
    ),
    subtotal,
    discount,
    isLoadingRules,
    isLoadingLinkedFeeRules,
    linkedFeeRulesError,
    isLoadingVatSettings,
    vatSettingsError,
    hasPeriodicBillingRule,
    billingMonths,
    ruleAmounts,
    isCheckingBlacklist,
    blacklistError,
    isBlacklisted,
    activeSanghBranch,
  });

  return {
    feeHeads,
    rules,
    items,
    includedItems,
    selectedLinkedItemIds,
    autoLinkedItemIds,
    hasPeriodicBillingRule,
    hasRecurringBillingRule,
    periodBillingMonths,
    periodicRuleId,
    monthlyPeriodicRuleIds,
    availableMonthlyPeriodicRuleIds,
    periodEndStrategy,
    defaultPeriodEndStrategy,
    shouldLockPeriodEndToFiscalYearEnd,
    paidFiscalYearFeeHeadIds: coveredFeeHeadIds,
    ruleAmounts,
    subtotal,
    vat,
    saveValidationMessages,
  };
}
