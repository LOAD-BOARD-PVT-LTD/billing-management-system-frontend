'use client';

import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  INVALID_HOTLINE_NUMBER_ERROR,
  INVALID_PHONE_NUMBER_ERROR,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';
import {
  DUPLICATE_BILLING_ENTITY_NAME_ERROR,
  findDuplicateBillingEntityByName,
  INVALID_BILLING_ENTITY_EMAIL_ERROR,
  isValidBillingEntityEmail,
  validateBillingEntity,
} from '../schemas/billing-entity.schema';
import type { BillingEntityFields, BillingEntityRecord } from '../types/billing-entity.types';

const fields: { key: keyof Omit<BillingEntityFields, 'status' | 'isDefault' | 'logoUrl'>; label: string; required?: boolean }[] = [
  { key: 'entity', label: 'इकाइको नाम', required: true },
  { key: 'registrationNumber', label: 'दर्ता नम्बर', required: true },
  { key: 'panNumber', label: 'प्यान नम्बर', required: true },
  { key: 'contactPerson', label: 'सम्पर्क व्यक्ति', required: true },
  { key: 'email', label: 'इमेल', required: true },
  { key: 'phoneNumber', label: 'फोन नम्बर', required: true },
  { key: 'hotlineNumber', label: 'हटलाइन नम्बर' },
  { key: 'website', label: 'वेबसाइट' },
];

export function BillingEntityForm({
  initialValue,
  existingEntities = [],
  editingId,
  allowDefaultToggle = true,
  isSubmitting,
  onSubmit,
  onCancel,
}: {
  initialValue: BillingEntityFields;
  existingEntities?: readonly Pick<BillingEntityRecord, 'id' | 'entity'>[];
  editingId?: string;
  allowDefaultToggle?: boolean;
  isSubmitting: boolean;
  onSubmit: (fields: BillingEntityFields) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initialValue);
  const [formError, setFormError] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const duplicateEntity = findDuplicateBillingEntityByName(form.entity, existingEntities, editingId);
  const emailInlineError =
    form.email.trim() && !isValidBillingEntityEmail(form.email)
      ? INVALID_BILLING_ENTITY_EMAIL_ERROR
      : null;
  const phoneInlineError = validatePhoneNumber(form.phoneNumber, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR,
  });
  const hotlineInlineError = validatePhoneNumber(form.hotlineNumber, {
    required: false,
    allowHotline: true,
    invalidMessage: INVALID_HOTLINE_NUMBER_ERROR,
  });

  const update = <K extends keyof BillingEntityFields>(key: K, value: BillingEntityFields[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingRef.current || isSubmitting) return;
    const error = validateBillingEntity(form, {
      existingEntities,
      excludeId: editingId,
    });
    if (error) {
      setFormError(error);
      return;
    }

    isSubmittingRef.current = true;
    try {
      await onSubmit({
        ...form,
        entity: form.entity.trim(),
        registrationNumber: form.registrationNumber.trim(),
        panNumber: form.panNumber.trim(),
        contactPerson: form.contactPerson.trim(),
        email: form.email.trim(),
        phoneNumber: form.phoneNumber.trim(),
        hotlineNumber: form.hotlineNumber.trim(),
        website: form.website.trim(),
        address: form.address.trim(),
      });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'बिलिङ इकाइ सुरक्षित गर्न सकिएन।');
    } finally {
      isSubmittingRef.current = false;
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map(({ key, label, required }) => {
            const hasDuplicateError = key === 'entity' && Boolean(duplicateEntity);
            const inlineError = hasDuplicateError
              ? DUPLICATE_BILLING_ENTITY_NAME_ERROR
              : key === 'email'
                ? emailInlineError
                : key === 'phoneNumber'
                  ? phoneInlineError
                  : key === 'hotlineNumber'
                    ? hotlineInlineError
                    : null;
            const isPhoneField = key === 'phoneNumber' || key === 'hotlineNumber';
            return (
              <label key={key} className="space-y-1.5 text-sm font-medium text-foreground">
                <span>{label}{required ? ' *' : ''}</span>
                <Input
                  type={key === 'email' ? 'email' : isPhoneField ? 'tel' : 'text'}
                  inputMode={isPhoneField ? 'tel' : undefined}
                  maxLength={isPhoneField ? PHONE_NUMBER_MAX_LENGTH : undefined}
                  value={form[key]}
                  required={required}
                  aria-invalid={Boolean(inlineError)}
                  onChange={(event) => update(
                    key,
                    isPhoneField
                      ? sanitizePhoneNumberInput(event.target.value, { allowHotline: key === 'hotlineNumber' })
                      : event.target.value,
                  )}
                  placeholder={key === 'phoneNumber' ? '9841234567' : key === 'hotlineNumber' ? '9841234567 / 057-522338' : label}
                />
                {inlineError ? (
                  <p role="alert" className="text-xs font-normal text-destructive">
                    {inlineError}
                  </p>
                ) : null}
              </label>
            );
          })}
          <label className="space-y-1.5 text-sm font-medium text-foreground">
            <span>अवस्था</span>
            <Select
              value={form.status}
              onValueChange={(value) => update('status', value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE')}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ACTIVE">सक्रिय</SelectItem>
                <SelectItem value="INACTIVE">निष्क्रिय</SelectItem>
              </SelectContent>
            </Select>
          </label>
          <label className="flex items-center gap-2 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={allowDefaultToggle ? form.isDefault : false}
              disabled={form.status !== 'ACTIVE' || !allowDefaultToggle}
              onChange={(event) => update('isDefault', event.target.checked)}
              className="size-4 accent-primary"
            />
            <span>
              मुख्य बिलिङ इकाइ
              {!allowDefaultToggle ? (
                <span className="ml-1 text-xs font-normal text-muted-foreground">(SuperAdmin मात्र)</span>
              ) : null}
            </span>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-foreground sm:col-span-2">
            <span>ठेगाना *</span>
            <Textarea
              value={form.address}
              required
              onChange={(event) => update('address', event.target.value)}
              placeholder="ठेगाना"
              rows={3}
            />
          </label>
        </div>
        {formError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t border-border px-6 py-4">
        <Button type="button" variant="outline" onClick={onCancel}>रद्द गर्नुहोस्</Button>
        <Button
          type="submit"
          loading={isSubmitting}
          disabled={isSubmitting || Boolean(duplicateEntity) || Boolean(emailInlineError) || Boolean(phoneInlineError) || Boolean(hotlineInlineError)}
        >
          {editingId ? 'परिवर्तन सुरक्षित गर्नुहोस्' : 'इकाइ सिर्जना गर्नुहोस्'}
        </Button>
      </div>
    </form>
  );
}
