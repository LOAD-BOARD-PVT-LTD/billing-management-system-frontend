'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getFocusedAmountDraft } from '@/features/billing/utils/amount-input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { FileUploader, toStoredFileReference, type StoredFileReference, type UploadedFileReference } from '@/shared/files';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import { getDefaultBillingEntityId } from '@/features/administration/billing-entities/utils/billing-entity-default';
import type { BillingRule, BillingRuleConfig, FeeHead, Frequency, Scope, Validity } from '@/features/billing-rules/model/types';
import {
  findCrossScopeFeeHeadRule,
  findDuplicateRule,
} from '@/features/billing-rules/schemas/billingRuleSchema';
import {
  buildFiscalYearIdentityResolver,
  normalizeFiscalYear,
  type FiscalYearIdentityResolver,
} from '@/features/billing-rules/utils/fee-head-name-validation';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import { getPeriodForFrequency, getValidityForFrequency, validityOptionsByFrequency } from '@/features/billing-rules/utils/rule-period-policy';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { VehicleTypeRuleMatrix, type VehicleRuleSubmission } from '@/features/billing-rules/components/VehicleTypeRuleMatrix';
import { useTranslations } from '@/utils/translations';

export interface BillingRuleFormProps {
  initialRule?: BillingRule | null;
  initialRules?: BillingRule[];
  config: BillingRuleConfig;
  vehicleCategories: VehicleTypeRecord[];
  billingEntities: BillingEntityRecord[];
  isLoadingBillingEntities?: boolean;
  billingEntitiesError?: string | null;
  onReloadBillingEntities?: () => void;
  currentFiscalYear?: string;
  currentScope?: Scope;
  isSaving?: boolean;
  onCancel: () => void;
  onSubmit: (rule: BillingRule, feeHead: FeeHead) => void | Promise<void>;
  onSubmitCommonRules?: (items: Array<{ rule: BillingRule; feeHead: FeeHead }>) => void | Promise<void>;
  onSubmitVehicleRules?: (submission: VehicleRuleSubmission) => void | Promise<void>;
}

interface CommonRuleFormRow {
  id: string;
  feeHeadId: string;
  amount: string;
  frequency: Frequency;
  validity: Validity;
  billingEntityId: string | null;
}

function dateInputValueToDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return undefined;
  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : undefined;
}

function dateToInputValue(date: Date | undefined): string {
  if (!date) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function findRuleConflictMessage(
  existingRules: readonly BillingRule[],
  formRulesSoFar: readonly BillingRule[],
  candidate: BillingRule,
  resolveFiscalYearIdentity: FiscalYearIdentityResolver,
): string | null {
  if (findCrossScopeFeeHeadRule(existingRules, candidate, resolveFiscalYearIdentity)) {
    return 'यो शुल्क शीर्षक पहिले नै Vehicle Type नियममा प्रयोग भइसकेको छ।';
  }
  if (findDuplicateRule(formRulesSoFar, candidate, resolveFiscalYearIdentity)) {
    return 'यो शुल्क शीर्षक र Billing Entity को समान नियम माथि नै थपिएको छ।';
  }
  if (findDuplicateRule(existingRules, candidate, resolveFiscalYearIdentity)) {
    return 'यो शुल्क शीर्षक, आर्थिक वर्ष र Billing Entity को समान नियम पहिले नै छ।';
  }
  return null;
}

const MEETING_DOCUMENT_VALIDATION = {
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const,
  allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif'] as const,
  maxFiles: 1,
};

function buildCommonCandidateRule(
  row: CommonRuleFormRow,
  fiscalYear: string,
  status: BillingRule['status'],
  effectiveDate: string,
  meetingReference: string,
  fallbackBillingEntityId: string | null,
  meetingDocument?: StoredFileReference,
): BillingRule {
  const validity = getValidityForFrequency(row.frequency, row.validity);
  const parsedAmount = Number(row.amount);
  return {
    id: row.id,
    feeHeadId: row.feeHeadId,
    fiscalYear,
    billingEntityId: row.billingEntityId ?? fallbackBillingEntityId,
    scope: 'COMMON',
    vehicleCategoryId: null,
    frequency: row.frequency,
    period: getPeriodForFrequency(row.frequency, validity),
    validity,
    amount: Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0,
    status,
    effectiveDate,
    meetingReference,
    ...(meetingDocument ? { meetingDocument } : {}),
  };
}

export function BillingRuleForm({
  initialRule,
  initialRules = [],
  config,
  vehicleCategories,
  billingEntities,
  isLoadingBillingEntities = false,
  billingEntitiesError,
  onReloadBillingEntities,
  currentFiscalYear,
  currentScope = 'COMMON',
  isSaving = false,
  onCancel,
  onSubmit,
  onSubmitCommonRules,
  onSubmitVehicleRules,
}: BillingRuleFormProps) {
  const { t } = useTranslations();
  const feeHeads = config.feeHeads;
  const resolveFiscalYearIdentity = buildFiscalYearIdentityResolver(config.fiscalYears);
  const defaultFiscalYear = config.fiscalYears.find((year) => year.status === 'ACTIVE' && year.isDefault)
    ?? config.fiscalYears.find((year) => year.status === 'ACTIVE')
    ?? config.fiscalYears[0];
  const initialFiscalYear = currentFiscalYear && currentFiscalYear !== 'all'
    ? currentFiscalYear
    : defaultFiscalYear?.id ?? '';
  const normalizedInitialFiscalYear = normalizeFiscalYear(initialFiscalYear, resolveFiscalYearIdentity);
  const initialFeeHeadId = config.feeHeads.find(
    (feeHead) => normalizeFiscalYear(feeHead.fiscalYear, resolveFiscalYearIdentity) === normalizedInitialFiscalYear,
  )?.id ?? '';
  const defaultBillingEntityId = getDefaultBillingEntityId(billingEntities);
  const isSubmittingRef = useRef(false);
  const [rule, setRule] = useState<BillingRule | null>(() => initialRule
    ? {
      ...initialRule,
      validity: getValidityForFrequency(initialRule.frequency, initialRule.validity),
      period: getPeriodForFrequency(
        initialRule.frequency,
        getValidityForFrequency(initialRule.frequency, initialRule.validity),
      ),
    }
    : {
      id: crypto.randomUUID(),
      feeHeadId: initialFeeHeadId,
      fiscalYear: initialFiscalYear,
      billingEntityId: defaultBillingEntityId || null,
      scope: currentScope,
      vehicleCategoryId: currentScope === 'VEHICLE_TYPE' ? vehicleCategories[0]?.id ?? null : null,
      frequency: 'ONE_TIME',
      period: null,
      validity: 'SAME_DAY',
      amount: 0,
      status: 'ACTIVE',
    });
  const [amount, setAmount] = useState(initialRule ? String(initialRule.amount) : '0');
  const [effectiveDate, setEffectiveDate] = useState(initialRule?.effectiveDate ?? '');
  const [meetingReference, setMeetingReference] = useState(initialRule?.meetingReference ?? '');
  const [meetingDocument, setMeetingDocument] = useState<UploadedFileReference | null>(() => initialRule?.meetingDocument ?? null);
  const [isUploadingMeetingDocument, setIsUploadingMeetingDocument] = useState(false);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [commonRows, setCommonRows] = useState<CommonRuleFormRow[]>(() => [{
    id: crypto.randomUUID(),
    feeHeadId: initialRule?.feeHeadId ?? initialFeeHeadId,
    amount: initialRule ? String(initialRule.amount) : '0',
    frequency: initialRule?.frequency ?? 'ONE_TIME',
    validity: initialRule
      ? getValidityForFrequency(initialRule.frequency, initialRule.validity)
      : 'SAME_DAY',
    billingEntityId: initialRule?.billingEntityId ?? (defaultBillingEntityId || null),
  }]);
  const activeBillingEntities = billingEntities.filter((entity) => entity.status === 'ACTIVE');
  const selectableEntities = activeBillingEntities;
  const resolvedBillingEntityId = (rule?.billingEntityId ?? defaultBillingEntityId) || null;
  const selectedBillingEntity = selectableEntities.find((entity) => entity.id === resolvedBillingEntityId);
  const existingRuleEntity = initialRule?.billingEntityId
    ? billingEntities.find((entity) => entity.id === initialRule.billingEntityId)
    : undefined;
  const canKeepExistingBillingEntity = Boolean(
    initialRule?.billingEntityId && initialRule.billingEntityId === rule?.billingEntityId,
  );
  const hasValidBillingEntity = Boolean(resolvedBillingEntityId)
    && (Boolean(selectedBillingEntity) || canKeepExistingBillingEntity);
  if (!rule) {
    return (
      <div className="space-y-4">
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          बिलिङ नियमको विवरण उपलब्ध छैन।
        </div>
      </div>
    );
  }

  const clearFieldError = (field: string) => {
    setFormError('');
    setFieldErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };
  const setField = <K extends keyof BillingRule>(field: K, value: BillingRule[K]) => {
    clearFieldError(field);
    setRule((current) => current ? { ...current, [field]: value } : current);
  };
  const normalizedRuleFiscalYear = normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity);
  const feeHeadsForYear = sortFeeHeadsByDisplayOrder(
    feeHeads.filter((feeHead) => {
      const isExistingRuleHead = initialRule?.feeHeadId === feeHead.id
        && normalizeFiscalYear(initialRule.fiscalYear, resolveFiscalYearIdentity) === normalizedRuleFiscalYear;
      return (normalizeFiscalYear(feeHead.fiscalYear, resolveFiscalYearIdentity) === normalizedRuleFiscalYear
        && (feeHead.status === 'ACTIVE' || isExistingRuleHead))
        || (isExistingRuleHead && feeHead.fiscalYear === null);
    }),
  );

  if (rule.scope === 'VEHICLE_TYPE' && onSubmitVehicleRules) {
    return (
      <div className="space-y-5">
        <VehicleTypeRuleMatrix
          config={config}
          initialRule={initialRule}
          initialRules={initialRules}
          vehicleCategories={vehicleCategories}
          billingEntities={billingEntities}
          currentFiscalYear={rule.fiscalYear}
          isLoadingBillingEntities={isLoadingBillingEntities}
          billingEntitiesError={billingEntitiesError}
          isSaving={isSaving}
          onReloadBillingEntities={onReloadBillingEntities}
          onCancel={onCancel}
          onSubmit={onSubmitVehicleRules}
        />
      </div>
    );
  }

  const isMultiRowCommonCreate = rule.scope === 'COMMON' && !initialRule && Boolean(onSubmitCommonRules);
  const liveRowConflicts = new Map<string, string>();
  if (isMultiRowCommonCreate && rule.fiscalYear) {
    const seenFormRules: BillingRule[] = [];
    for (const row of commonRows) {
      if (!row.feeHeadId) continue;
      const candidate = buildCommonCandidateRule(
        row,
        rule.fiscalYear,
        rule.status,
        effectiveDate,
        meetingReference.trim(),
        defaultBillingEntityId || null,
      );
      const conflict = findRuleConflictMessage(config.rules, seenFormRules, candidate, resolveFiscalYearIdentity);
      if (conflict) {
        liveRowConflicts.set(row.id, conflict);
      }
      seenFormRules.push(candidate);
    }
  }

  const singleRuleConflict = !isMultiRowCommonCreate && rule.fiscalYear && rule.feeHeadId
    ? findRuleConflictMessage(
        config.rules,
        [],
        {
          ...rule,
          billingEntityId: resolvedBillingEntityId,
          amount: Number.isFinite(Number(amount)) && Number(amount) >= 0 ? Number(amount) : 0,
          vehicleCategoryId: rule.scope === 'COMMON' ? null : rule.vehicleCategoryId,
          period: getPeriodForFrequency(rule.frequency, getValidityForFrequency(rule.frequency, rule.validity)),
          validity: getValidityForFrequency(rule.frequency, rule.validity),
        },
        resolveFiscalYearIdentity,
      )
    : null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingRef.current || isSaving) return;
    setFormError('');
    const errors: Record<string, string> = {};
    const resolvedCommonRows = commonRows.map((row) => ({
      ...row,
      billingEntityId: row.billingEntityId ?? (defaultBillingEntityId || null),
    }));
    if (!rule.fiscalYear) errors.fiscalYear = t('billing.ruleForm.fiscalYearRequired');
    if (rule.scope === 'COMMON' && !effectiveDate) errors.effectiveDate = t('billing.ruleForm.effectiveDateRequired');
    const reference = meetingReference.trim();
    if (rule.scope === 'COMMON' && !reference) errors.meetingReference = t('billing.ruleForm.meetingReferenceRequired');
    if (isUploadingMeetingDocument) {
      setFormError('मिटिङ कागजात अपलोड हुँदैछ। अपलोड पूरा भएपछि सेभ गर्नुहोस्।');
      return;
    }
    const storedMeetingDocument = meetingDocument ? toStoredFileReference(meetingDocument) : undefined;
    if (rule.scope === 'COMMON' && !initialRule && onSubmitCommonRules) {
      const seenFormRules: BillingRule[] = [];
      let firstConflictMessage = '';
      resolvedCommonRows.forEach((row) => {
        const parsedAmount = Number(row.amount);
        if (!row.feeHeadId) errors[`${row.id}.feeHeadId`] = t('billing.ruleForm.feeHeadRequired');
        if (!row.amount.trim()) errors[`${row.id}.amount`] = t('billing.ruleForm.amountRequired');
        else if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
          errors[`${row.id}.amount`] = t('billing.ruleForm.amountNonnegative');
        }
        if (!row.billingEntityId) {
          errors[`${row.id}.billingEntityId`] = isLoadingBillingEntities || billingEntitiesError
            ? t('billing.ruleForm.billingEntityUnavailable')
            : t('billing.ruleForm.billingEntityRequired');
        }
        if (row.feeHeadId && row.billingEntityId && rule.fiscalYear && Number.isFinite(parsedAmount) && parsedAmount >= 0) {
          const candidate = buildCommonCandidateRule(
            row,
            rule.fiscalYear,
            rule.status,
            effectiveDate,
            reference,
            defaultBillingEntityId || null,
            storedMeetingDocument,
          );
          const conflict = findRuleConflictMessage(config.rules, seenFormRules, candidate, resolveFiscalYearIdentity);
          if (conflict) {
            errors[`${row.id}.feeHeadId`] = conflict;
            if (!firstConflictMessage) firstConflictMessage = conflict;
          }
          seenFormRules.push(candidate);
        }
      });
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        setFormError(firstConflictMessage || t('billing.ruleForm.completeRequired'));
        const firstInvalidRow = resolvedCommonRows.find((row) =>
          errors[`${row.id}.feeHeadId`] || errors[`${row.id}.amount`] || errors[`${row.id}.billingEntityId`],
        );
        if (firstInvalidRow) {
          const firstInvalidField = ['feeHeadId', 'amount', 'billingEntityId']
            .find((field) => errors[`${firstInvalidRow.id}.${field}`]);
          if (firstInvalidField) {
            window.requestAnimationFrame(() => document.getElementById(`common-rule-row-${firstInvalidRow.id}-${firstInvalidField}`)?.focus());
          }
        }
        return;
      }
      const items = resolvedCommonRows.map((row) => {
        const parsedAmount = Number(row.amount);
        const feeHead = feeHeadsForYear.find((item) => item.id === row.feeHeadId);
        if (!feeHead || !row.billingEntityId || !Number.isFinite(parsedAmount) || parsedAmount < 0) return null;

        const commonRule: BillingRule = {
          id: row.id,
          feeHeadId: row.feeHeadId,
          fiscalYear: rule.fiscalYear,
          billingEntityId: row.billingEntityId,
          scope: 'COMMON',
          vehicleCategoryId: null,
          frequency: row.frequency,
          period: getPeriodForFrequency(row.frequency, getValidityForFrequency(row.frequency, row.validity)),
          validity: getValidityForFrequency(row.frequency, row.validity),
          amount: parsedAmount,
          status: rule.status,
          effectiveDate,
          meetingReference: reference,
          ...(storedMeetingDocument ? { meetingDocument: storedMeetingDocument } : {}),
        };

        return {
          feeHead,
          rule: commonRule,
        };
      });
      if (items.some((item) => item === null)) {
        setFormError(t('billing.ruleForm.completeRequired'));
        return;
      }
      isSubmittingRef.current = true;
      try {
        await onSubmitCommonRules(items.filter((item): item is NonNullable<typeof item> => item !== null));
      } finally {
        isSubmittingRef.current = false;
      }
      return;
    }
    const parsedAmount = Number(amount);
    if (!rule.feeHeadId) errors.feeHeadId = t('billing.ruleForm.feeHeadRequired');
    if (!amount.trim()) errors.amount = t('billing.ruleForm.amountRequired');
    else if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      errors.amount = t('billing.ruleForm.amountNonnegative');
    }
    if (!hasValidBillingEntity) errors.billingEntityId = isLoadingBillingEntities
      ? t('billing.ruleForm.billingEntityUnavailable')
      : t('billing.ruleForm.billingEntityRequired');

    const candidateRule: BillingRule = {
      ...rule,
      billingEntityId: resolvedBillingEntityId,
      amount: Number.isFinite(parsedAmount) && parsedAmount >= 0 ? parsedAmount : 0,
      effectiveDate,
      meetingReference: reference,
      meetingDocument: storedMeetingDocument,
      vehicleCategoryId: rule.scope === 'COMMON' ? null : rule.vehicleCategoryId,
      period: getPeriodForFrequency(rule.frequency, getValidityForFrequency(rule.frequency, rule.validity)),
      validity: getValidityForFrequency(rule.frequency, rule.validity),
    };
    const conflictError = !errors.feeHeadId && !errors.fiscalYear && !errors.billingEntityId
      ? findRuleConflictMessage(config.rules, [], candidateRule, resolveFiscalYearIdentity)
      : null;
    if (conflictError) {
      errors.feeHeadId = conflictError;
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError(conflictError || t('billing.ruleForm.completeRequired'));
      const fieldOrder = ['fiscalYear', 'feeHeadId', 'amount', 'billingEntityId', 'effectiveDate', 'meetingReference'];
      const firstInvalidField = fieldOrder.find((field) => errors[field]);
      const invalidFieldIds: Record<string, string> = {
        fiscalYear: 'common-rule-fiscalYear',
        feeHeadId: 'common-rule-feeHeadId',
        amount: 'common-rule-amount',
        billingEntityId: 'common-rule-billingEntityId',
        effectiveDate: 'common-rule-effective-date',
        meetingReference: 'common-rule-meeting-reference',
      };
      if (firstInvalidField) {
        window.requestAnimationFrame(() => document.getElementById(invalidFieldIds[firstInvalidField])?.focus());
      }
      return;
    }
    const feeHead = feeHeadsForYear.find((item) => item.id === rule.feeHeadId);
    if (!feeHead) {
      setFieldErrors({ feeHeadId: t('billing.ruleForm.feeHeadRequired') });
      setFormError(t('billing.ruleForm.completeRequired'));
      return;
    }
    if (!selectedBillingEntity && !canKeepExistingBillingEntity) return;
    isSubmittingRef.current = true;
    try {
      await onSubmit(candidateRule, feeHead);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <form className="space-y-5" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <section className="space-y-5 rounded-xl border border-border bg-card p-4 sm:p-6">
         <div>
          <h3 className="text-base font-semibold">Common Type Rule</h3>
          <p className="text-sm text-muted-foreground">यो नियम कुन सवारीमा लागू हुन्छ छान्नुहोस्।</p>
        </div>
        <div className={rule.scope === 'COMMON' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-4' : 'grid gap-4 md:grid-cols-3'}>
          <div className="space-y-2">
            <Label htmlFor="common-rule-fiscal-year">
              वित्तीय वर्ष {rule.scope === 'COMMON' ? <span className="text-destructive">*</span> : null}
            </Label>
            <Select value={rule.fiscalYear} onValueChange={(value) => {
              clearFieldError('fiscalYear');
              const normalizedNextYear = normalizeFiscalYear(value, resolveFiscalYearIdentity);
              const matchingFeeHeads = feeHeads.filter((feeHead) =>
                normalizeFiscalYear(feeHead.fiscalYear, resolveFiscalYearIdentity) === normalizedNextYear
                && (feeHead.status === 'ACTIVE' || (
                  initialRule?.feeHeadId === feeHead.id
                  && normalizeFiscalYear(initialRule.fiscalYear, resolveFiscalYearIdentity) === normalizedNextYear
                )));
              setRule((current) => current ? {
                ...current,
                fiscalYear: value,
                feeHeadId: matchingFeeHeads.some((feeHead) => feeHead.id === current.feeHeadId)
                  ? current.feeHeadId
                  : matchingFeeHeads[0]?.id ?? '',
              } : current);
              setCommonRows((rows) => rows.map((row) => ({
                ...row,
                feeHeadId: matchingFeeHeads.some((feeHead) => feeHead.id === row.feeHeadId)
                  ? row.feeHeadId
                  : matchingFeeHeads[0]?.id ?? '',
              })));
            }}>
              <SelectTrigger id="common-rule-fiscalYear" aria-invalid={Boolean(fieldErrors.fiscalYear)} aria-describedby={fieldErrors.fiscalYear ? 'common-rule-fiscalYear-error' : undefined}>
                <SelectValue placeholder="वित्तीय वर्ष छान्नुहोस्" />
              </SelectTrigger>
              <SelectContent>
                {config.fiscalYears.map((year) => (
                  <SelectItem key={year.id} value={year.id}>{year.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.fiscalYear ? <p id="common-rule-fiscalYear-error" role="alert" className="text-xs text-destructive">{fieldErrors.fiscalYear}</p> : null}
          </div>

          {rule.scope === 'COMMON' ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="common-rule-effective-date">लागु मिति <span className="text-destructive">*</span></Label>
                <NepaliDatePicker
                  id="common-rule-effective-date"
                  value={dateInputValueToDate(effectiveDate)}
                  onChange={(date) => {
                    setEffectiveDate(dateToInputValue(date));
                    clearFieldError('effectiveDate');
                  }}
                  placeholder="मिति छान्नुहोस्..."
                  required
                  aria-invalid={Boolean(fieldErrors.effectiveDate)}
                  aria-describedby={fieldErrors.effectiveDate ? 'common-rule-effectiveDate-error' : undefined}
                />
                {fieldErrors.effectiveDate ? <p id="common-rule-effectiveDate-error" role="alert" className="text-xs text-destructive">{fieldErrors.effectiveDate}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="common-rule-meeting-reference">कुन मिटिङबाट पास <span className="text-destructive">*</span></Label>
                <Input
                  id="common-rule-meeting-reference"
                  value={meetingReference}
                  onChange={(event) => {
                    setMeetingReference(event.target.value);
                    clearFieldError('meetingReference');
                  }}
                  placeholder="उदाहरण: २०८२/०३/२१ को संचालक समिति बैठक"
                  aria-invalid={Boolean(fieldErrors.meetingReference)}
                  aria-describedby={fieldErrors.meetingReference ? 'common-rule-meetingReference-error' : undefined}
                />
                {fieldErrors.meetingReference ? <p id="common-rule-meetingReference-error" role="alert" className="text-xs text-destructive">{fieldErrors.meetingReference}</p> : null}
              </div>
              <div className="space-y-2">
                <Label htmlFor="common-rule-meeting-document">मिटिङ कागजात</Label>
                <FileUploader
                  variant="compact"
                  multiple={false}
                  value={meetingDocument ? [meetingDocument] : []}
                  onChange={(files) => {
                    setMeetingDocument(files[0] ?? null);
                    setFormError('');
                  }}
                  onUploadingChange={setIsUploadingMeetingDocument}
                  validation={MEETING_DOCUMENT_VALIDATION}
                  label="कागजात अपलोड"
                  helperText="JPG, JPEG, PNG वा PDF"
                  disabled={isSaving}
                />
              </div>
            </>
          ) : null}

          {rule.scope === 'VEHICLE_TYPE' ? <div className="space-y-2">
            <Label htmlFor="common-rule-fee-head">शुल्क शीर्षक</Label>
            <Select value={rule.feeHeadId} onValueChange={(value) => setField('feeHeadId', value)}>
              <SelectTrigger id="common-rule-fee-head">
                <SelectValue placeholder="शुल्क शीर्षक छान्नुहोस्" />
              </SelectTrigger>
              <SelectContent>
                {feeHeadsForYear.map((feeHead) => (
                  <SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div> : null}

          {rule.scope === 'VEHICLE_TYPE' ? (
            <div className="space-y-2">
              <Label htmlFor="common-rule-vehicle-category">सवारी श्रेणी</Label>
              <Select
                value={rule.vehicleCategoryId ?? ''}
                onValueChange={(value) => setField('vehicleCategoryId', value)}
              >
                <SelectTrigger id="common-rule-vehicle-category">
                  <SelectValue placeholder="सवारी श्रेणी छान्नुहोस्" />
                </SelectTrigger>
                <SelectContent>
                  {vehicleCategories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>{category.category}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {rule.scope === 'VEHICLE_TYPE' ? <div className="space-y-2">
            <Label htmlFor="common-rule-billing-entity">Billing Entity</Label>
            <Select
              value={resolvedBillingEntityId ?? ''}
              onValueChange={(value) => {
                const entity = selectableEntities.find((record) => record.id === value);
                if (entity) {
                  setRule((current) => current
                    ? { ...current, billingEntityId: entity.id }
                    : current);
                }
              }}
              disabled={isLoadingBillingEntities || selectableEntities.length === 0 || Boolean(billingEntitiesError)}
            >
              <SelectTrigger id="common-rule-billing-entity">
                <SelectValue
                  placeholder={
                    isLoadingBillingEntities
                      ? 'संस्था लोड हुँदैछ...'
                      : billingEntitiesError
                        ? 'संस्था लोड गर्न सकिएन'
                        : 'संस्था छान्नुहोस्'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {canKeepExistingBillingEntity && initialRule?.billingEntityId && !selectedBillingEntity ? (
                  <SelectItem value={initialRule.billingEntityId}>
                    {existingRuleEntity
                      ? `${existingRuleEntity.entity} · निष्क्रिय`
                      : `हालको संस्था सूचीमा छैन (${initialRule.billingEntityId})`}
                  </SelectItem>
                ) : null}
                {selectableEntities.map((entity) => (
                  <SelectItem key={entity.id} value={entity.id}>
                    {entity.entity}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {billingEntitiesError ? (
              <p role="alert" className="text-xs text-destructive">
                Billing Entity लोड गर्न सकिएन: {billingEntitiesError}
                {onReloadBillingEntities ? (
                  <Button type="button" variant="link" size="xs" className="ml-1 h-auto p-0" onClick={onReloadBillingEntities}>
                    पुनः प्रयास
                  </Button>
                ) : null}
              </p>
            ) : !isLoadingBillingEntities && selectableEntities.length === 0 ? (
              <p role="alert" className="text-xs text-destructive">Billing Entity सूची खाली छ।</p>
            ) : null}
          </div> : null}
        </div>
        <Table containerClassName="rounded-lg border-border">
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">सि.नं.</TableHead>
                <TableHead className="min-w-56">नियमको नाम{rule.scope === 'COMMON' ? ' *' : ''}</TableHead>
                <TableHead className="min-w-32">रकम{rule.scope === 'COMMON' ? ' *' : ''}</TableHead>
                <TableHead className="min-w-40">शुल्क प्रकार</TableHead>
                <TableHead className="min-w-44">मान्य अवधि अन्त्य</TableHead>
                <TableHead className="min-w-48">Billing Entity *</TableHead>
                {rule.scope === 'COMMON' && !initialRule && onSubmitCommonRules ? (
                  <TableHead className="w-12 text-center">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Common Rule पंक्ति थप्नुहोस्"
                      onClick={() => setCommonRows((rows) => {
                        const targetEntityId = defaultBillingEntityId || null;
                        const nextFreeFeeHead = feeHeadsForYear.find((feeHead) => (
                          !rows.some((row) => row.feeHeadId === feeHead.id)
                          && !findRuleConflictMessage(
                            config.rules,
                            [],
                            buildCommonCandidateRule(
                              {
                                id: 'preview-next-row',
                                feeHeadId: feeHead.id,
                                amount: '0',
                                frequency: 'ONE_TIME',
                                validity: 'SAME_DAY',
                                billingEntityId: targetEntityId,
                              },
                              rule.fiscalYear,
                              rule.status,
                              effectiveDate,
                              meetingReference.trim(),
                              targetEntityId,
                            ),
                            resolveFiscalYearIdentity,
                          )
                        ));
                        return [...rows, {
                          id: crypto.randomUUID(),
                          feeHeadId: nextFreeFeeHead?.id ?? '',
                          amount: '0',
                          frequency: 'ONE_TIME',
                          validity: 'SAME_DAY',
                          billingEntityId: targetEntityId,
                        }];
                      })}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rule.scope === 'COMMON' && !initialRule && onSubmitCommonRules ? commonRows.map((row, index) => {
                const rowFeeHeadError = fieldErrors[`${row.id}.feeHeadId`] ?? liveRowConflicts.get(row.id);
                return (
              <TableRow key={row.id}>
                <TableCell className="text-muted-foreground">{index + 1}</TableCell>
                <TableCell>
                  <Select
                    value={row.feeHeadId}
                    onValueChange={(value) => {
                      setCommonRows((rows) => rows.map((item) => item.id === row.id ? { ...item, feeHeadId: value } : item));
                      clearFieldError(`${row.id}.feeHeadId`);
                    }}
                  >
                    <SelectTrigger
                      id={`common-rule-row-${row.id}-feeHeadId`}
                      aria-label={`नियमको नाम ${index + 1}`}
                      aria-invalid={Boolean(rowFeeHeadError)}
                      aria-describedby={rowFeeHeadError ? `common-rule-row-${row.id}-feeHeadId-error` : undefined}
                    ><SelectValue placeholder="शुल्क शीर्षक छान्नुहोस्" /></SelectTrigger>
                    <SelectContent>
                      {feeHeadsForYear.map((feeHead) => (
                        <SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {rowFeeHeadError ? <p id={`common-rule-row-${row.id}-feeHeadId-error`} role="alert" className="mt-1 text-xs text-destructive">{rowFeeHeadError}</p> : null}
                </TableCell>
                <TableCell>
                  <Input
                    id={`common-rule-row-${row.id}-amount`}
                    aria-label={`रकम ${index + 1}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.amount}
                    onFocus={() => {
                      const focused = getFocusedAmountDraft(row.amount);
                      if (focused !== row.amount) {
                        setCommonRows((rows) => rows.map((item) => item.id === row.id ? { ...item, amount: focused } : item));
                      }
                    }}
                    onBlur={() => {
                      if (!row.amount.trim()) {
                        setCommonRows((rows) => rows.map((item) => item.id === row.id ? { ...item, amount: '0' } : item));
                      }
                    }}
                    onChange={(event) => {
                      setCommonRows((rows) => rows.map((item) => item.id === row.id ? { ...item, amount: event.target.value } : item));
                      clearFieldError(`${row.id}.amount`);
                    }}
                    aria-invalid={Boolean(fieldErrors[`${row.id}.amount`])}
                    aria-describedby={fieldErrors[`${row.id}.amount`] ? `common-rule-row-${row.id}-amount-error` : undefined}
                    className="min-w-24"
                  />
                  {fieldErrors[`${row.id}.amount`] ? <p id={`common-rule-row-${row.id}-amount-error`} role="alert" className="mt-1 text-xs text-destructive">{fieldErrors[`${row.id}.amount`]}</p> : null}
                </TableCell>
                <TableCell>
                  <Select value={row.frequency} onValueChange={(value) => {
                    const frequency = value as Frequency;
                    setCommonRows((rows) => rows.map((item) => item.id === row.id ? {
                      ...item,
                      frequency,
                      validity: getValidityForFrequency(frequency, item.validity),
                    } : item));
                  }}>
                    <SelectTrigger aria-label={`शुल्क प्रकार ${index + 1}`}><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="ONE_TIME">एकपटक</SelectItem><SelectItem value="PERIODIC">आवधिक</SelectItem></SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Select value={row.validity} onValueChange={(value) => setCommonRows((rows) => rows.map((item) => item.id === row.id ? { ...item, validity: value as Validity } : item))}>
                    <SelectTrigger aria-label={`मान्य अवधि अन्त्य ${index + 1}`}><SelectValue /></SelectTrigger>
                    <SelectContent>{validityOptionsByFrequency[row.frequency].map((validity) => <SelectItem key={validity.value} value={validity.value}>{validity.label}</SelectItem>)}</SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Select
                    value={row.billingEntityId ?? defaultBillingEntityId}
                    onValueChange={(value) => {
                      setCommonRows((rows) => rows.map((item) => item.id === row.id ? { ...item, billingEntityId: value } : item));
                      clearFieldError(`${row.id}.billingEntityId`);
                    }}
                    disabled={isLoadingBillingEntities || selectableEntities.length === 0 || Boolean(billingEntitiesError)}
                  >
                    <SelectTrigger
                      id={`common-rule-row-${row.id}-billingEntityId`}
                      aria-label={`Billing Entity ${index + 1}`}
                      aria-invalid={Boolean(fieldErrors[`${row.id}.billingEntityId`])}
                      aria-describedby={fieldErrors[`${row.id}.billingEntityId`] ? `common-rule-row-${row.id}-billingEntityId-error` : undefined}
                      className="min-w-40"
                    ><SelectValue placeholder={isLoadingBillingEntities ? 'संस्था लोड हुँदैछ...' : billingEntitiesError ? 'संस्था लोड गर्न सकिएन' : 'संस्था छान्नुहोस्'} /></SelectTrigger>
                    <SelectContent>{selectableEntities.map((entity) => <SelectItem key={entity.id} value={entity.id}>{entity.entity}</SelectItem>)}</SelectContent>
                  </Select>
                  {fieldErrors[`${row.id}.billingEntityId`] ? <p id={`common-rule-row-${row.id}-billingEntityId-error`} role="alert" className="mt-1 text-xs text-destructive">{fieldErrors[`${row.id}.billingEntityId`]}</p> : null}
                </TableCell>
                <TableCell className="text-center">
                  {commonRows.length > 1 ? <Button type="button" variant="ghost" size="icon-sm" aria-label={`पंक्ति ${index + 1} हटाउनुहोस्`}
                    onClick={() => setCommonRows((rows) => rows.filter((item) => item.id !== row.id))}>
                    <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                  </Button> : null}
                </TableCell>
              </TableRow>
                );
              }) : <TableRow>
                <TableCell className="text-muted-foreground">1</TableCell>
                <TableCell>
                  <Select value={rule.feeHeadId} onValueChange={(value) => setField('feeHeadId', value)}>
                    <SelectTrigger
                      id="common-rule-feeHeadId"
                      aria-label="नियमको नाम"
                      aria-invalid={Boolean(fieldErrors.feeHeadId || singleRuleConflict)}
                      aria-describedby={fieldErrors.feeHeadId || singleRuleConflict ? 'common-rule-feeHeadId-error' : undefined}
                    ><SelectValue placeholder="शुल्क शीर्षक छान्नुहोस्" /></SelectTrigger>
                    <SelectContent>
                      {feeHeadsForYear.map((feeHead) => (
                        <SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors.feeHeadId || singleRuleConflict ? (
                    <p id="common-rule-feeHeadId-error" role="alert" className="mt-1 text-xs text-destructive">
                      {fieldErrors.feeHeadId ?? singleRuleConflict}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Input
                    id="common-rule-amount"
                    aria-label="रकम"
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onFocus={() => {
                      const focused = getFocusedAmountDraft(amount);
                      if (focused !== amount) {
                        setAmount(focused);
                      }
                    }}
                    onBlur={() => {
                      if (!amount.trim()) {
                        setAmount('0');
                      }
                    }}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      clearFieldError('amount');
                    }}
                    aria-invalid={Boolean(fieldErrors.amount)}
                    aria-describedby={fieldErrors.amount ? 'common-rule-amount-error' : undefined}
                    className="min-w-24"
                  />
                  {fieldErrors.amount ? <p id="common-rule-amount-error" role="alert" className="text-xs text-destructive">{fieldErrors.amount}</p> : null}
                </TableCell>
                <TableCell>
                  <Select
                    value={rule.frequency}
                    onValueChange={(value) => {
                      const frequency = value as Frequency;
                      const validity = getValidityForFrequency(frequency, rule.validity);
                      setRule((current) => current ? {
                        ...current,
                        frequency,
                        period: getPeriodForFrequency(frequency, validity),
                        validity,
                      } : current);
                    }}
                  >
                    <SelectTrigger aria-label="शुल्क प्रकार"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ONE_TIME">एकपटक</SelectItem>
                      <SelectItem value="PERIODIC">आवधिक</SelectItem>
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Select value={rule.validity} onValueChange={(value) => {
                    const validity = value as Validity;
                    setRule((current) => current ? {
                      ...current,
                      validity,
                      period: getPeriodForFrequency(current.frequency, validity),
                    } : current);
                  }}>
                    <SelectTrigger aria-label="मान्य अवधि अन्त्य"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {validityOptionsByFrequency[rule.frequency].map((validity) => (
                        <SelectItem key={validity.value} value={validity.value}>{validity.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell>
                  <Select
                    value={resolvedBillingEntityId ?? ''}
                    onValueChange={(value) => setField('billingEntityId', value)}
                    disabled={isLoadingBillingEntities || selectableEntities.length === 0 || Boolean(billingEntitiesError)}
                  >
                    <SelectTrigger
                      id="common-rule-billingEntityId"
                      aria-label="Billing Entity"
                      aria-invalid={Boolean(fieldErrors.billingEntityId)}
                      aria-describedby={fieldErrors.billingEntityId ? 'common-rule-billingEntityId-error' : undefined}
                    ><SelectValue placeholder="संस्था छान्नुहोस्" /></SelectTrigger>
                    <SelectContent>
                      {canKeepExistingBillingEntity && initialRule?.billingEntityId && !selectedBillingEntity ? (
                        <SelectItem value={initialRule.billingEntityId}>
                          {existingRuleEntity
                            ? `${existingRuleEntity.entity} · निष्क्रिय`
                            : `हालको संस्था सूचीमा छैन (${initialRule.billingEntityId})`}
                        </SelectItem>
                      ) : null}
                      {selectableEntities.map((entity) => <SelectItem key={entity.id} value={entity.id}>{entity.entity}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {rule.scope === 'COMMON' && billingEntitiesError ? (
                    <p role="alert" className="mt-1 text-xs text-destructive">
                      {t('billing.ruleForm.billingEntityUnavailable')}
                      {onReloadBillingEntities ? (
                        <Button type="button" variant="link" size="xs" className="ml-1 h-auto p-0" onClick={onReloadBillingEntities}>
                          पुनः प्रयास
                        </Button>
                      ) : null}
                    </p>
                  ) : null}
                  {rule.scope === 'COMMON' && !isLoadingBillingEntities && !billingEntitiesError && selectableEntities.length === 0 ? (
                    <p role="alert" className="mt-1 text-xs text-destructive">{t('billing.ruleForm.billingEntityRequired')}</p>
                  ) : null}
                  {fieldErrors.billingEntityId ? <p id="common-rule-billingEntityId-error" role="alert" className="text-xs text-destructive">{fieldErrors.billingEntityId}</p> : null}
                </TableCell>
                {rule.scope === 'COMMON' && !initialRule && onSubmitCommonRules ? <TableCell /> : null}
              </TableRow>}
            </TableBody>
          </Table>
        {rule.scope === 'COMMON' ? (
          <p className="text-xs text-muted-foreground">{t('billing.ruleForm.zeroAmountHint')}</p>
        ) : null}

        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/20 p-3">
          <Checkbox
            id="billing-rule-active"
            checked={rule.status === 'ACTIVE'}
            onCheckedChange={(checked) => setField('status', checked === true ? 'ACTIVE' : 'INACTIVE')}
          />
          <Label htmlFor="billing-rule-active" className="cursor-pointer font-normal">नियम सक्रिय गर्नुहोस्</Label>
        </div>
      </section>

      {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}

      <div className="flex justify-end gap-3 border-t border-border pt-4">
        <Button type="button" variant="outline" disabled={isSaving} onClick={onCancel}>
          रद्द गर्नुहोस्
        </Button>
        <Button type="submit" disabled={isSaving || isUploadingMeetingDocument}>
          {isSaving ? 'सुरक्षित हुँदैछ...' : initialRule ? 'अपडेट गर्नुहोस्' : 'सुरक्षित गर्नुहोस्'}
        </Button>
      </div>
    </form>
  );
}
