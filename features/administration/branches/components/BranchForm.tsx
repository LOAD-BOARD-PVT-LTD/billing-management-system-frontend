'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import { sanitizePhoneNumberInput, validatePhoneNumber } from '@/lib/validation/phone';
import { toEnglishDigits } from '@/utils/numbers';
import {
  DUPLICATE_BRANCH_CODE_ERROR,
  DUPLICATE_BRANCH_NAME_ERROR,
  findDuplicateBranchByCode,
  findDuplicateBranchByName,
  parseBranchMutationError,
  parseReceiptStartNumberInput,
  validateBranch,
} from '../schemas/branch.schema';
import type { BranchFields, BranchRecord } from '../types/branch.types';

export function BranchForm({
  initialValue,
  existingBranches = [],
  editingId,
  entities,
  isSaving,
  onSubmit,
  onCancel,
}: {
  initialValue: BranchFields;
  existingBranches?: readonly Pick<BranchRecord, 'id' | 'name' | 'code'>[];
  editingId?: string;
  entities: BillingEntityRecord[];
  isSaving: boolean;
  onSubmit: (fields: BranchFields) => Promise<void>;
  onCancel: () => void;
}) {
  const selectableEntities = entities.filter(
    (entity) => entity.status === 'ACTIVE' || initialValue.billingEntityIds.includes(entity.id),
  );
  const hasActiveEntity = selectableEntities.some((entity) => entity.status === 'ACTIVE');
  const [form, setForm] = useState<BranchFields>(() => {
    const base: BranchFields = {
      ...initialValue,
      receiptStartNumber: initialValue.receiptStartNumber ?? 1,
    };
    if (!editingId && base.billingEntityIds.length === 0) {
      const defaultActiveEntity = selectableEntities.find((entity) => entity.status === 'ACTIVE');
      if (defaultActiveEntity) {
        return { ...base, billingEntityIds: [defaultActiveEntity.id] };
      }
    }
    return base;
  });
  const [receiptStartNumberDraft, setReceiptStartNumberDraft] = useState<string>(
    () => String(initialValue.receiptStartNumber ?? 1),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [serverFieldError, setServerFieldError] = useState<{ field?: 'name' | 'code' | 'phone' | 'billingEntityIds' | 'receiptStartNumber'; message: string } | null>(null);
  const isSubmittingRef = useRef(false);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const duplicateCode = findDuplicateBranchByCode(form.code, existingBranches, editingId);
  const duplicateName = findDuplicateBranchByName(form.name, existingBranches, editingId);

  const nameInlineError = duplicateName
    ? DUPLICATE_BRANCH_NAME_ERROR
    : serverFieldError?.field === 'name'
      ? serverFieldError.message
      : null;
  const codeInlineError = duplicateCode
    ? DUPLICATE_BRANCH_CODE_ERROR
    : serverFieldError?.field === 'code'
      ? serverFieldError.message
      : null;
  const phoneInlineError =
    validatePhoneNumber(form.phone, { required: false })
    ?? (serverFieldError?.field === 'phone' ? serverFieldError.message : null);
  const billingEntityInlineError = serverFieldError?.field === 'billingEntityIds'
    ? serverFieldError.message
    : null;
  const parsedReceiptStartNumber = parseReceiptStartNumberInput(receiptStartNumberDraft);
  const receiptStartNumberInlineError = (
    receiptStartNumberDraft.trim() === '' || parsedReceiptStartNumber === undefined
      ? 'सुरु रसिद नम्बर १ वा सोभन्दा बढी पूर्ण संख्या हुनुपर्छ।'
      : serverFieldError?.field === 'receiptStartNumber'
        ? serverFieldError.message
        : null
  );
  const previewStartNumber = parsedReceiptStartNumber ?? 1;

  const update = <K extends keyof BranchFields>(key: K, value: BranchFields[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError(null);
    setServerFieldError(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingRef.current || isSaving) return;
    const candidateForm: BranchFields = {
      ...form,
      receiptStartNumber: parsedReceiptStartNumber ?? 0,
    };
    const issue = validateBranch(candidateForm, {
      existingBranches,
      excludeId: editingId,
      requireBillingEntity: hasActiveEntity,
    });
    if (issue) {
      setServerFieldError(issue.field ? { field: issue.field, message: issue.message } : null);
      setFormError(issue.message);
      if (issue.field === 'phone') {
        phoneInputRef.current?.focus();
        phoneInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      return;
    }
    isSubmittingRef.current = true;
    try {
      await onSubmit({
        ...candidateForm,
        name: form.name.trim(),
        code: form.code.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        contactPerson: form.contactPerson.trim(),
      });
    } catch (error) {
      const parsed = parseBranchMutationError(error);
      setServerFieldError(parsed.field ? { field: parsed.field, message: parsed.message } : null);
      setFormError(parsed.message);
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium">शाखाको नाम *
            <Input
              value={form.name}
              required
              aria-invalid={Boolean(nameInlineError)}
              onChange={(event) => update('name', event.target.value)}
              placeholder="मुख्य शाखा"
            />
            {nameInlineError ? (
              <p role="alert" className="text-xs font-normal text-destructive">
                {nameInlineError}
              </p>
            ) : null}
          </label>
          <label className="space-y-1.5 text-sm font-medium">शाखा कोड *
            <Input
              value={form.code}
              required
              aria-invalid={Boolean(codeInlineError)}
              onChange={(event) => update('code', event.target.value)}
              placeholder="KTM01"
            />
            {codeInlineError ? (
              <p role="alert" className="text-xs font-normal text-destructive">
                {codeInlineError}
              </p>
            ) : null}
          </label>
          <label className="space-y-1.5 text-sm font-medium">फोन नम्बर
            <Input
              ref={phoneInputRef}
              type="tel"
              inputMode="tel"
              value={form.phone}
              aria-invalid={Boolean(phoneInlineError)}
              onChange={(event) => update('phone', sanitizePhoneNumberInput(event.target.value))}
              placeholder="9841234567"
            />
            {phoneInlineError ? (
              <p role="alert" className="text-xs font-normal text-destructive">
                {phoneInlineError}
              </p>
            ) : null}
          </label>
          <label className="space-y-1.5 text-sm font-medium">सम्पर्क व्यक्ति / व्यवस्थापक
            <Input value={form.contactPerson} onChange={(event) => update('contactPerson', event.target.value)} placeholder="राम बहादुर" />
          </label>
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">ठेगाना
            <Input value={form.address} onChange={(event) => update('address', event.target.value)} placeholder="वडा नं. १, काठमाडौं" />
          </label>
          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="text-sm font-medium">
              सम्बन्धित बिलिङ इकाइ{hasActiveEntity ? ' *' : ''}
            </legend>
            {selectableEntities.length ? (
              <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
                {selectableEntities.map((entity) => (
                  <label key={entity.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={form.billingEntityIds.includes(entity.id)}
                      onCheckedChange={(checked) => {
                        const selected = new Set(form.billingEntityIds);
                        if (checked === true) selected.add(entity.id);
                        else selected.delete(entity.id);
                        update('billingEntityIds', Array.from(selected));
                      }}
                    />
                    <span>
                      {entity.entity}
                      {entity.status !== 'ACTIVE' ? ' (निष्क्रिय)' : ''}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                बिलिङ इकाइहरू लोड भएनन्। शाखा सिर्जना गरी पछि बिलिङ इकाइ जोड्न सक्नुहुन्छ।
              </p>
            )}
            {billingEntityInlineError ? (
              <p role="alert" className="text-xs font-normal text-destructive">
                {billingEntityInlineError}
              </p>
            ) : null}
          </fieldset>
          <label className="space-y-1.5 text-sm font-medium">सुरु रसिद नम्बर
            <Input
              type="text"
              inputMode="numeric"
              value={receiptStartNumberDraft}
              aria-invalid={Boolean(receiptStartNumberInlineError)}
              onChange={(event) => {
                const raw = toEnglishDigits(event.target.value);
                setReceiptStartNumberDraft(raw);
                const parsed = parseReceiptStartNumberInput(raw);
                update('receiptStartNumber', parsed ?? 0);
              }}
              placeholder="1"
            />
            {receiptStartNumberInlineError ? (
              <p role="alert" className="text-xs font-normal text-destructive">
                {receiptStartNumberInlineError}
              </p>
            ) : (
              <p className="text-xs font-normal text-muted-foreground">
                पहिलो रसिद नम्बर: {form.code.trim() || '0'}.{previewStartNumber}
              </p>
            )}
          </label>
          <label className="space-y-1.5 text-sm font-medium">
            अवस्था
            <Select value={form.status} onValueChange={(value) => update('status', value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE')}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">सञ्चालित</SelectItem>
                <SelectItem value="INACTIVE">निष्क्रिय</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <Checkbox
              checked={form.allowManualReceiptAmountOverride}
              onCheckedChange={(checked) => update('allowManualReceiptAmountOverride', checked === true)}
            />
            रसिद रकम म्यानुअल रूपमा परिवर्तन गर्न अनुमति
          </label>
        </div>
        {formError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t border-border px-6 py-4">
        <Button type="button" variant="outline" onClick={onCancel}>रद्द गर्नुहोस्</Button>
        <Button
          type="submit"
          loading={isSaving}
          disabled={isSaving || Boolean(duplicateCode) || Boolean(duplicateName)}
        >
          {editingId ? 'परिवर्तन सुरक्षित गर्नुहोस्' : 'शाखा सिर्जना गर्नुहोस्'}
        </Button>
      </div>
    </form>
  );
}
