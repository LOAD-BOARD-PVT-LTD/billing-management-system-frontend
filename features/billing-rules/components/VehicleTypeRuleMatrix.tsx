'use client';

import { Fragment, useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getFocusedAmountDraft } from '@/features/billing/utils/amount-input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import { getDefaultBillingEntityId } from '@/features/administration/billing-entities/utils/billing-entity-default';
import type { BillingRule, BillingRuleConfig, FeeHead, Frequency, Period, Validity } from '@/features/billing-rules/model/types';
import {
  findCrossScopeFeeHeadRule,
  findDuplicateRule,
} from '@/features/billing-rules/schemas/billingRuleSchema';
import {
  buildFiscalYearIdentityResolver,
  normalizeFiscalYear,
  type FiscalYearIdentityResolver,
} from '@/features/billing-rules/utils/fee-head-name-validation';
import { getPeriodForFrequency, getValidityForFrequency, validityOptionsByFrequency } from '@/features/billing-rules/utils/rule-period-policy';
import { resolveVehicleMatrixRuleIds } from '@/features/billing-rules/utils/vehicle-rule-edit-state';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { FileUploader, toStoredFileReference, type StoredFileReference, type UploadedFileReference } from '@/shared/files';

const MEETING_DOCUMENT_VALIDATION = {
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const,
  allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif'] as const,
  maxFiles: 1,
};

export interface VehicleRuleEntry {
  rule: BillingRule;
  feeHead: FeeHead;
}

export interface VehicleRuleSubmission {
  fiscalYear: string;
  effectiveDate: string;
  meetingReference: string;
  meetingDocument?: StoredFileReference;
  editingVehicleCategoryId?: string;
  entries: VehicleRuleEntry[];
}

interface VehicleTypeRuleMatrixProps {
  config: BillingRuleConfig;
  initialRule?: BillingRule | null;
  initialRules: BillingRule[];
  vehicleCategories: VehicleTypeRecord[];
  billingEntities: BillingEntityRecord[];
  currentFiscalYear: string;
  isLoadingBillingEntities: boolean;
  billingEntitiesError?: string | null;
  isSaving: boolean;
  onReloadBillingEntities?: () => void;
  onCancel: () => void;
  onSubmit: (submission: VehicleRuleSubmission) => void | Promise<void>;
}

interface FeeHeadColumn {
  id: string;
  feeHeadId: string;
  sourceRuleId?: string;
  billingEntityId: string;
  frequency: Frequency;
  period: Period | null;
  validity: Validity;
}

interface VehicleRow {
  id: string;
  vehicleCategoryId: string;
  amounts: Record<string, string>;
  locked: boolean;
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

function makeColumn(feeHeadId = '', rule?: BillingRule, defaultBillingEntityId = ''): FeeHeadColumn {
  const frequency = rule?.frequency ?? 'PERIODIC';
  const validity = getValidityForFrequency(frequency, rule?.validity ?? 'SAME_DAY');
  return {
    id: crypto.randomUUID(),
    feeHeadId,
    sourceRuleId: rule?.id,
    billingEntityId: rule?.billingEntityId ?? defaultBillingEntityId,
    frequency,
    period: getPeriodForFrequency(frequency, validity),
    validity,
  };
}

function makeInitialColumns(
  config: BillingRuleConfig,
  rules: BillingRule[],
  fiscalYear: string,
  defaultBillingEntityId: string,
  vehicleCategoryId?: string,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
) {
  const normalizedFy = normalizeFiscalYear(fiscalYear, resolveFiscalYearIdentity);
  const yearRules = rules.filter((rule) =>
    rule.scope === 'VEHICLE_TYPE'
    && normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity) === normalizedFy
    && (!vehicleCategoryId || rule.vehicleCategoryId === vehicleCategoryId),
  );
  const feeHeadIds = vehicleCategoryId
    ? Array.from(new Set(yearRules.map((rule) => rule.feeHeadId)))
    : [];
  if (feeHeadIds.length > 0) {
    return feeHeadIds.map((feeHeadId) => makeColumn(
      feeHeadId,
      yearRules.find((rule) => rule.feeHeadId === feeHeadId),
      defaultBillingEntityId,
    ));
  }
  const firstFeeHead = config.feeHeads.find((feeHead) =>
    normalizeFiscalYear(feeHead.fiscalYear, resolveFiscalYearIdentity) === normalizedFy
    && feeHead.status === 'ACTIVE',
  );
  return [makeColumn(firstFeeHead?.id ?? '', undefined, defaultBillingEntityId)];
}

function makeInitialRows(
  rules: BillingRule[],
  fiscalYear: string,
  columns: FeeHeadColumn[],
  vehicleCategoryId?: string,
  resolveFiscalYearIdentity?: FiscalYearIdentityResolver,
): VehicleRow[] {
  const normalizedFy = normalizeFiscalYear(fiscalYear, resolveFiscalYearIdentity);
  const yearRules = rules.filter((rule) =>
    rule.scope === 'VEHICLE_TYPE'
    && normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity) === normalizedFy,
  );
  const selectedVehicleCategoryId = vehicleCategoryId ?? '';
  return [{
    id: crypto.randomUUID(),
    vehicleCategoryId: selectedVehicleCategoryId,
    locked: Boolean(vehicleCategoryId),
    amounts: Object.fromEntries(columns.map((column) => {
      const existing = yearRules.find((rule) =>
        rule.vehicleCategoryId === selectedVehicleCategoryId && rule.feeHeadId === column.feeHeadId,
      );
      return [column.id, existing ? String(existing.amount) : '0'];
    })),
  }];
}

export function VehicleTypeRuleMatrix({
  config,
  initialRule,
  initialRules,
  vehicleCategories,
  billingEntities,
  currentFiscalYear,
  isLoadingBillingEntities,
  billingEntitiesError,
  isSaving,
  onReloadBillingEntities,
  onCancel,
  onSubmit,
}: VehicleTypeRuleMatrixProps) {
  const initialYear = initialRule?.fiscalYear ?? currentFiscalYear;
  const resolveFiscalYearIdentity = buildFiscalYearIdentityResolver(config.fiscalYears);
  const [fiscalYear, setFiscalYear] = useState(initialYear);
  const [effectiveDate, setEffectiveDate] = useState(initialRule?.effectiveDate ?? '');
  const [meetingReference, setMeetingReference] = useState(initialRule?.meetingReference ?? '');
  const [meetingDocument, setMeetingDocument] = useState<UploadedFileReference | null>(() => {
    if (initialRule?.meetingDocument) return initialRule.meetingDocument;
    if (initialRule?.vehicleCategoryId) {
      const normalizedFy = normalizeFiscalYear(initialYear, resolveFiscalYearIdentity);
      return initialRules.find((rule) => (
        rule.scope === 'VEHICLE_TYPE'
        && rule.vehicleCategoryId === initialRule.vehicleCategoryId
        && normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity) === normalizedFy
        && rule.meetingDocument
      ))?.meetingDocument ?? null;
    }
    return null;
  });
  const [isUploadingMeetingDocument, setIsUploadingMeetingDocument] = useState(false);
  const isSubmittingRef = useRef(false);
  const [columns, setColumns] = useState(() => makeInitialColumns(
    config,
    initialRules,
    initialYear,
    getDefaultBillingEntityId(billingEntities),
    initialRule?.vehicleCategoryId ?? undefined,
    resolveFiscalYearIdentity,
  ));
  const defaultBillingEntityId = getDefaultBillingEntityId(billingEntities);
  const [rows, setRows] = useState(() => makeInitialRows(
    initialRules,
    initialYear,
    columns,
    initialRule?.vehicleCategoryId ?? undefined,
    resolveFiscalYearIdentity,
  ));
  const [formError, setFormError] = useState('');
  const activeBillingEntities = billingEntities.filter((entity) => entity.status === 'ACTIVE');
  const normalizedFiscalYear = normalizeFiscalYear(fiscalYear, resolveFiscalYearIdentity);
  const allYearRules = initialRules.filter((rule) =>
    rule.scope === 'VEHICLE_TYPE'
    && normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity) === normalizedFiscalYear,
  );
  const yearRules = allYearRules.filter((rule) =>
    !initialRule || rule.vehicleCategoryId === initialRule.vehicleCategoryId,
  );
  const yearFeeHeads = config.feeHeads.filter((feeHead) =>
    normalizeFiscalYear(feeHead.fiscalYear, resolveFiscalYearIdentity) === normalizedFiscalYear
    && (feeHead.status === 'ACTIVE' || yearRules.some((rule) => rule.feeHeadId === feeHead.id)),
  );
  const availableFeeHeads = yearFeeHeads;

  const changeFiscalYear = (nextFiscalYear: string) => {
    const nextColumns = makeInitialColumns(
      config,
      initialRules,
      nextFiscalYear,
      getDefaultBillingEntityId(billingEntities),
      initialRule?.vehicleCategoryId ?? undefined,
      resolveFiscalYearIdentity,
    );
    setFiscalYear(nextFiscalYear);
    setColumns(nextColumns);
    setRows(makeInitialRows(
      initialRules,
      nextFiscalYear,
      nextColumns,
      initialRule?.vehicleCategoryId ?? undefined,
      resolveFiscalYearIdentity,
    ));
    setFormError('');
  };

  const updateColumn = (columnId: string, changes: Partial<FeeHeadColumn>) => {
    setColumns((current) => current.map((column) =>
      column.id === columnId ? { ...column, ...changes } : column,
    ));
  };

  const addColumn = () => {
    const selectedFeeHeadIds = new Set(columns.map((column) => column.feeHeadId).filter(Boolean));
    const nextFeeHead = availableFeeHeads.find((feeHead) => !selectedFeeHeadIds.has(feeHead.id));
    const existing = initialRule
      ? yearRules.find((rule) => rule.feeHeadId === nextFeeHead?.id)
      : undefined;
    const nextColumn = {
      ...makeColumn(nextFeeHead?.id ?? '', existing),
      billingEntityId: existing?.billingEntityId ?? getDefaultBillingEntityId(billingEntities),
    };
    setColumns((current) => [...current, nextColumn]);
    setRows((current) => current.map((row) => ({
      ...row,
      amounts: { ...row.amounts, [nextColumn.id]: '0' },
    })));
  };

  const removeColumn = (columnId: string) => {
    setColumns((current) => current.filter((column) => column.id !== columnId));
    setRows((current) => current.map((row) => {
      const amounts = { ...row.amounts };
      delete amounts[columnId];
      return { ...row, amounts };
    }));
  };

  const addRow = () => {
    setRows((current) => [...current, {
      id: crypto.randomUUID(),
      vehicleCategoryId: '',
      locked: false,
      amounts: Object.fromEntries(columns.map((column) => [column.id, '0'])),
    }]);
  };

  const removeRow = (rowId: string) => {
    setRows((current) => current.filter((row) => row.id !== rowId));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingRef.current || isSaving) return;
    setFormError('');
    if (!fiscalYear) {
      setFormError('वित्तीय वर्ष चयन गर्नुहोस्।');
      return;
    }
    if (!effectiveDate) {
      setFormError('लागु मिति चयन गर्नुहोस्।');
      return;
    }
    const reference = meetingReference.trim();
    if (!reference) {
      setFormError('कुन मिटिङबाट पास भएको हो लेख्नुहोस्।');
      return;
    }
    if (isUploadingMeetingDocument) {
      setFormError('मिटिङ कागजात अपलोड हुँदैछ। अपलोड पूरा भएपछि सेभ गर्नुहोस्।');
      return;
    }
    const storedMeetingDocument = meetingDocument ? toStoredFileReference(meetingDocument) : undefined;
    const selectedFeeHeadIds = columns.map((column) => column.feeHeadId);
    if (selectedFeeHeadIds.some((id) => !id)) {
      setFormError('प्रत्येक शुल्क स्तम्भका लागि शुल्क शीर्षक चयन गर्नुहोस् वा खाली स्तम्भ हटाउनुहोस्।');
      return;
    }
    if (new Set(selectedFeeHeadIds).size !== selectedFeeHeadIds.length) {
      setFormError('एउटै शुल्क शीर्षक एकभन्दा बढी स्तम्भमा चयन गर्न मिल्दैन।');
      return;
    }

    const selectedVehicleIds = rows.map((row) => row.vehicleCategoryId).filter(Boolean);
    if (selectedVehicleIds.length !== rows.length) {
      setFormError('प्रत्येक पङ्क्तिका लागि सवारी प्रकार चयन गर्नुहोस्।');
      return;
    }
    if (new Set(selectedVehicleIds).size !== selectedVehicleIds.length) {
      setFormError('एउटै सवारी प्रकार एकभन्दा बढी पङ्क्तिमा चयन गर्न मिल्दैन।');
      return;
    }

    const resolvedRuleIds = resolveVehicleMatrixRuleIds({
      rows,
      columns,
      initialRule,
      allYearRules,
      yearRules,
    });
    const entries: VehicleRuleEntry[] = [];
    for (const row of rows) {
      for (const column of columns) {
        const feeHead = yearFeeHeads.find((item) => item.id === column.feeHeadId);
        if (!feeHead) {
          setFormError('चयन गरिएको शुल्क शीर्षक यो आर्थिक वर्षमा उपलब्ध छैन।');
          return;
        }
        const rawAmount = row.amounts[column.id] ?? '0';
        const amount = rawAmount.trim() ? Number(rawAmount) : 0;
        if (!Number.isFinite(amount) || amount < 0) {
          setFormError(`${feeHead.name} को रकम शून्य वा त्यसभन्दा बढी हुनुपर्छ।`);
          return;
        }
        const assignedRuleId = resolvedRuleIds.get(`${row.id}::${column.id}`) ?? crypto.randomUUID();
        const existingRule = allYearRules.find((rule) => rule.id === assignedRuleId);
        const billingEntityId = column.billingEntityId || existingRule?.billingEntityId || defaultBillingEntityId;
        if (!billingEntityId) {
          setFormError(`${feeHead.name} का लागि Billing Entity चयन गर्नुहोस्।`);
          return;
        }
        const normalizedValidity = getValidityForFrequency(column.frequency, column.validity);
        const candidateRule: BillingRule = {
          id: assignedRuleId,
          feeHeadId: feeHead.id,
          fiscalYear,
          billingEntityId,
          scope: 'VEHICLE_TYPE',
          vehicleCategoryId: row.vehicleCategoryId,
          frequency: column.frequency,
          period: getPeriodForFrequency(column.frequency, normalizedValidity),
          validity: normalizedValidity,
          amount,
          status: 'ACTIVE',
          effectiveDate,
          meetingReference: reference,
          meetingDocument: storedMeetingDocument,
        };

        if (findCrossScopeFeeHeadRule(config.rules, candidateRule, resolveFiscalYearIdentity)) {
          setFormError(`"${feeHead.name}" शुल्क शीर्षक पहिले नै Common नियममा प्रयोग भइसकेको छ।`);
          return;
        }

        const duplicateRule = findDuplicateRule(config.rules, candidateRule, resolveFiscalYearIdentity);
        if (duplicateRule) {
          const vehicleCategoryName = vehicleCategories.find((item) => item.id === row.vehicleCategoryId)?.category
            ?? row.vehicleCategoryId;
          setFormError(
            `"${vehicleCategoryName}" र "${feeHead.name}" का लागि यो आर्थिक वर्षमा बिलिङ नियम पहिले नै छ। परिवर्तन गर्न अवस्थित नियम सम्पादन गर्नुहोस्।`,
          );
          return;
        }

        entries.push({
          feeHead,
          rule: candidateRule,
        });
      }
    }
    if (entries.length === 0 && (!initialRule || yearRules.length === 0)) {
      setFormError('कम्तीमा एउटा सवारी प्रकार र शुल्क शीर्षकको रकम प्रविष्ट गर्नुहोस्।');
      return;
    }
    isSubmittingRef.current = true;
    try {
      await onSubmit({
        fiscalYear,
        effectiveDate,
        meetingReference: reference,
        ...(storedMeetingDocument ? { meetingDocument: storedMeetingDocument } : {}),
        ...(initialRule?.vehicleCategoryId ? { editingVehicleCategoryId: initialRule.vehicleCategoryId } : {}),
        entries,
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <form className="space-y-10" onSubmit={(event) => void handleSubmit(event)}>
      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div>
          <h3 className="text-base font-semibold">Vehicle Type Rule</h3>
          <p className="text-sm text-muted-foreground">यो नियम कुन सवारीमा लागू हुन्छ छान्नुहोस्।</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="vehicle-rule-fiscal-year">वित्तीय वर्ष <span className="text-destructive">*</span></Label>
            <Select value={fiscalYear} onValueChange={changeFiscalYear}>
              <SelectTrigger id="vehicle-rule-fiscal-year" aria-required="true">
                <SelectValue placeholder="वित्तीय वर्ष छान्नुहोस्" />
              </SelectTrigger>
              <SelectContent>
                {config.fiscalYears.map((year) => (
                  <SelectItem key={year.id} value={year.id}>{year.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vehicle-rule-effective-date">लागु मिति <span className="text-destructive">*</span></Label>
            <NepaliDatePicker
              id="vehicle-rule-effective-date"
              value={dateInputValueToDate(effectiveDate)}
              onChange={(date) => setEffectiveDate(dateToInputValue(date))}
              placeholder="मिति छान्नुहोस्..."
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vehicle-rule-meeting-reference">कुन मिटिङबाट पास <span className="text-destructive">*</span></Label>
            <Input
              id="vehicle-rule-meeting-reference"
              required
              value={meetingReference}
              onChange={(event) => setMeetingReference(event.target.value)}
              placeholder="उदाहरण: २०८२/०३/२१ को संचालक समिति बैठक"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="vehicle-rule-meeting-document">मिटिङ कागजात</Label>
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
        </div>

        {billingEntitiesError ? (
          <p role="alert" className="text-xs text-destructive">
            Billing Entity लोड गर्न सकिएन: {billingEntitiesError}
            {onReloadBillingEntities ? (
              <Button type="button" variant="link" size="xs" className="ml-1 h-auto p-0" onClick={onReloadBillingEntities}>
                पुनः प्रयास
              </Button>
            ) : null}
          </p>
        ) : null}

        <Table className="min-w-max" containerClassName="mt-10 mb-4 rounded-lg border-border bg-muted/20">
            <TableHeader >
              <TableRow>
                <TableHead className="min-w-12 align-middle">सि.नं.</TableHead>
                <TableHead className="min-w-48 align-middle">वाहन प्रकार</TableHead>
                {columns.map((column) => {
                  const available = availableFeeHeads.filter((feeHead) =>
                    !columns.some((item) => item.id !== column.id && item.feeHeadId === feeHead.id),
                  );
                  return (
                    <Fragment key={column.id}>
                      <TableHead className="min-w-64 align-top normal-case">
                        <div className="space-y-2 pt-1">
                        <Select
                          value={column.feeHeadId}
                          onValueChange={(feeHeadId) => {
                            const existing = initialRule
                              ? yearRules.find((rule) => rule.feeHeadId === feeHeadId)
                              : undefined;
                            const defaultColumn = makeColumn(feeHeadId, existing);
                            updateColumn(column.id, {
                              ...defaultColumn,
                              id: column.id,
                              sourceRuleId: existing?.id ?? column.sourceRuleId,
                              billingEntityId: existing?.billingEntityId ?? (column.billingEntityId || defaultBillingEntityId),
                            });
                          }}
                        >
                          <SelectTrigger aria-label="शुल्क शीर्षक छान्नुहोस्">
                            <SelectValue placeholder="शुल्क शीर्षक" />
                          </SelectTrigger>
                          <SelectContent>
                            {available.map((feeHead) => (
                              <SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div>
                          {(() => {
                            const selectedEntityId = column.billingEntityId
                              || yearRules.find((rule) => rule.feeHeadId === column.feeHeadId)?.billingEntityId
                              || defaultBillingEntityId;
                            const legacyInactiveEntity = selectedEntityId
                              ? billingEntities.find(
                                (entity) => entity.id === selectedEntityId && entity.status === 'INACTIVE',
                              )
                              : undefined;
                            const columnSelectableEntities = legacyInactiveEntity && initialRule
                              ? [...activeBillingEntities, legacyInactiveEntity]
                              : activeBillingEntities;
                            return (
                              <Select
                                value={selectedEntityId}
                                onValueChange={(billingEntityId) => updateColumn(column.id, { billingEntityId })}
                                disabled={isLoadingBillingEntities || columnSelectableEntities.length === 0}
                              >
                                <SelectTrigger aria-label="Billing Entity छान्नुहोस्">
                                  <SelectValue placeholder="Billing Entity" />
                                </SelectTrigger>
                                <SelectContent>
                                  {columnSelectableEntities.map((entity) => (
                                    <SelectItem key={entity.id} value={entity.id}>
                                      {entity.entity}{entity.status === 'INACTIVE' ? ' · निष्क्रिय' : ''}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            );
                          })()}
                        </div>
                        <Select
                          value={column.frequency}
                          onValueChange={(value) => {
                            const frequency = value as Frequency;
                            const validity = getValidityForFrequency(frequency, column.validity);
                            updateColumn(column.id, {
                              frequency,
                              period: getPeriodForFrequency(frequency, validity),
                              validity,
                            });
                          }}
                        >
                          <SelectTrigger aria-label="शुल्क आवृत्ति छान्नुहोस्">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ONE_TIME">एकपटक</SelectItem>
                            <SelectItem value="PERIODIC">आवधिक</SelectItem>
                          </SelectContent>
                        </Select>
                        <Select
                          value={column.validity}
                          onValueChange={(value) => {
                            const validity = value as Validity;
                            updateColumn(column.id, {
                              validity,
                              period: getPeriodForFrequency(column.frequency, validity),
                            });
                          }}
                        >
                          <SelectTrigger aria-label="लागु हुने समय छान्नुहोस्">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {validityOptionsByFrequency[column.frequency].map((validity) => (
                              <SelectItem key={validity.value} value={validity.value}>{validity.label}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        </div>
                      </TableHead>
                      <TableHead className="w-12 min-w-12 px-2 align-middle">
                        <TableActionIconButton
                          aria-label="शुल्क शीर्षक स्तम्भ हटाउनुहोस्"
                          title="हटाउनुहोस्"
                          onClick={() => removeColumn(column.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                        </TableActionIconButton>
                      </TableHead>
                    </Fragment>
                  );
                })}
                <TableHead className="w-12 align-middle">
                  <TableActionIconButton
                    aria-label="शुल्क शीर्षक थप्नुहोस्"
                    title="शुल्क शीर्षक थप्नुहोस्"
                    onClick={addColumn}
                    disabled={availableFeeHeads.length === columns.filter((column) => column.feeHeadId).length}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </TableActionIconButton>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, index) => {
                const selectedVehicleIds = new Set(rows.filter((item) => item.id !== row.id).map((item) => item.vehicleCategoryId));
                return (
                  <TableRow key={row.id}>
                    <TableCell className="text-muted-foreground">{index + 1}</TableCell>
                    <TableCell>
                      <Select
                        value={row.vehicleCategoryId}
                        onValueChange={(vehicleCategoryId) => setRows((current) => current.map((item) =>
                          item.id === row.id ? { ...item, vehicleCategoryId } : item,
                        ))}
                      >
                        <SelectTrigger aria-label={`पङ्क्ति ${index + 1} सवारी प्रकार`}>
                          <SelectValue placeholder="सूचीबाट छान्नुहोस्" />
                        </SelectTrigger>
                        <SelectContent>
                          {vehicleCategories.map((category) => (
                            <SelectItem key={category.id} value={category.id} disabled={selectedVehicleIds.has(category.id)}>
                              {category.category}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                    {columns.map((column) => (
                      <Fragment key={column.id}>
                        <TableCell>
                          <Input
                            aria-label={`${row.vehicleCategoryId || `पङ्क्ति ${index + 1}`} - रकम`}
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.amounts[column.id] ?? ''}
                            onFocus={() => {
                              const currentAmount = row.amounts[column.id] ?? '';
                              const focused = getFocusedAmountDraft(currentAmount);
                              if (focused !== currentAmount) {
                                setRows((current) => current.map((item) =>
                                  item.id === row.id
                                    ? { ...item, amounts: { ...item.amounts, [column.id]: focused } }
                                    : item,
                                ));
                              }
                            }}
                            onBlur={() => {
                              const currentAmount = row.amounts[column.id] ?? '';
                              if (!currentAmount.trim()) {
                                setRows((current) => current.map((item) =>
                                  item.id === row.id
                                    ? { ...item, amounts: { ...item.amounts, [column.id]: '0' } }
                                    : item,
                                ));
                              }
                            }}
                            onChange={(event) => setRows((current) => current.map((item) =>
                              item.id === row.id
                                ? { ...item, amounts: { ...item.amounts, [column.id]: event.target.value } }
                                : item,
                            ))}
                            className="min-w-36"
                          />
                        </TableCell>
                        <TableCell className="w-12 min-w-12 px-2" />
                      </Fragment>
                    ))}
                    <TableCell>
                      {!row.locked && (
                        <TableActionIconButton
                          aria-label={`पङ्क्ति ${index + 1} हटाउनुहोस्`}
                          title="पङ्क्ति हटाउनुहोस्"
                          onClick={() => removeRow(row.id)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                        </TableActionIconButton>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              <TableRow>
                <TableCell colSpan={columns.length * 2 + 3} className="text-right">
                  <TableActionIconButton
                    aria-label="सवारी प्रकार पङ्क्ति थप्नुहोस्"
                    title="सवारी प्रकार थप्नुहोस्"
                    onClick={addRow}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </TableActionIconButton>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
      </section>

      <div className="flex justify-end gap-3 border-t border-border pt-4">
        <Button type="button" variant="outline" disabled={isSaving} onClick={onCancel}>
          रद्द गर्नुहोस्
        </Button>
        <Button type="submit" disabled={isSaving || isLoadingBillingEntities || isUploadingMeetingDocument}>
          {isSaving ? 'सुरक्षित हुँदैछ...' : initialRule ? 'अपडेट गर्नुहोस्' : 'सेभ गर्नुहोस्'}
        </Button>
      </div>
    </form>
  );
}
