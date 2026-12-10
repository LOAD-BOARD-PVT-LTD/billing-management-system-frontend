'use client';

import { useState, type FormEvent } from 'react';
import { Building2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type {
  BillingEntityFields,
  BillingEntityStatus,
} from '@/features/administration/billing-entities/types/billing-entity.types';
import {
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';

const EMPTY_FIELDS: BillingEntityFields = {
  entity: '',
  registrationNumber: '',
  panNumber: '',
  contactPerson: '',
  email: '',
  phoneNumber: '',
  hotlineNumber: '',
  website: '',
  address: '',
  status: 'ACTIVE',
  isDefault: false,
};

export interface OrganizationFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialValues?: BillingEntityFields | null;
  mode: 'create' | 'edit';
  isSaving: boolean;
  onSubmit: (fields: BillingEntityFields) => Promise<void>;
}

function OrganizationFormContent({
  initialValues,
  mode,
  isSaving,
  onSubmit,
  onCancel,
}: {
  initialValues?: BillingEntityFields | null;
  mode: 'create' | 'edit';
  isSaving: boolean;
  onSubmit: (fields: BillingEntityFields) => Promise<void>;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<BillingEntityFields>(initialValues ?? EMPTY_FIELDS);
  const [formError, setFormError] = useState<string | null>(null);

  const phoneInlineError = validatePhoneNumber(fields.phoneNumber, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN,
  });
  const hotlineInlineError = validatePhoneNumber(fields.hotlineNumber, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN,
  });

  const updateField = <K extends keyof BillingEntityFields>(key: K, value: BillingEntityFields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
    if (formError) setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = fields.entity.trim();
    if (!trimmedName) {
      setFormError('Organization / entity name is required.');
      return;
    }
    const phoneValidationError = phoneInlineError ?? hotlineInlineError;
    if (phoneValidationError) {
      setFormError(phoneValidationError);
      return;
    }

    const payload: BillingEntityFields = {
      entity: trimmedName,
      registrationNumber: fields.registrationNumber.trim(),
      panNumber: fields.panNumber.trim(),
      contactPerson: fields.contactPerson.trim(),
      email: fields.email.trim(),
      phoneNumber: fields.phoneNumber.trim(),
      hotlineNumber: fields.hotlineNumber.trim(),
      website: fields.website.trim(),
      address: fields.address.trim(),
      status: fields.status,
      isDefault: fields.isDefault,
    };

    try {
      await onSubmit(payload);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Unable to save organization.');
    }
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <DialogHeader>
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
            <Building2 className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <DialogTitle>{mode === 'edit' ? 'Edit Organization' : 'New Organization'}</DialogTitle>
            <DialogDescription>
              {mode === 'edit'
                ? 'Update organization identity, contact metadata, and operational status.'
                : 'Register a new tenant / billing organization backed by BillingEntityResource.'}
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {formError ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {formError}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="platform-org-entity">Organization Name *</Label>
          <Input
            id="platform-org-entity"
            value={fields.entity}
            onChange={(event) => updateField('entity', event.target.value)}
            placeholder="e.g. Narayani Transport Sangh"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-pan">PAN Number</Label>
          <Input
            id="platform-org-pan"
            value={fields.panNumber}
            onChange={(event) => updateField('panNumber', event.target.value)}
            placeholder="e.g. 601234567"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-reg">Registration No.</Label>
          <Input
            id="platform-org-reg"
            value={fields.registrationNumber}
            onChange={(event) => updateField('registrationNumber', event.target.value)}
            placeholder="e.g. REG-2081-01"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-contact">Contact Person</Label>
          <Input
            id="platform-org-contact"
            value={fields.contactPerson}
            onChange={(event) => updateField('contactPerson', event.target.value)}
            placeholder="Primary administrator"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-email">Email</Label>
          <Input
            id="platform-org-email"
            type="email"
            value={fields.email}
            onChange={(event) => updateField('email', event.target.value)}
            placeholder="admin@organization.org"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-phone">Phone Number</Label>
          <Input
            id="platform-org-phone"
            type="tel"
            inputMode="numeric"
            maxLength={PHONE_NUMBER_MAX_LENGTH}
            pattern="[0-9]{10}"
            value={fields.phoneNumber}
            aria-invalid={Boolean(phoneInlineError)}
            onChange={(event) => updateField('phoneNumber', sanitizePhoneNumberInput(event.target.value))}
            placeholder="9841234567"
          />
          {phoneInlineError ? (
            <p role="alert" className="text-xs text-destructive">{phoneInlineError}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-hotline">Hotline / Secondary</Label>
          <Input
            id="platform-org-hotline"
            type="tel"
            inputMode="numeric"
            maxLength={PHONE_NUMBER_MAX_LENGTH}
            pattern="[0-9]{10}"
            value={fields.hotlineNumber}
            aria-invalid={Boolean(hotlineInlineError)}
            onChange={(event) => updateField('hotlineNumber', sanitizePhoneNumberInput(event.target.value))}
            placeholder="9841234567"
          />
          {hotlineInlineError ? (
            <p role="alert" className="text-xs text-destructive">{hotlineInlineError}</p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-address">Office Address</Label>
          <Input
            id="platform-org-address"
            value={fields.address}
            onChange={(event) => updateField('address', event.target.value)}
            placeholder="City, District"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-website">Website</Label>
          <Input
            id="platform-org-website"
            value={fields.website}
            onChange={(event) => updateField('website', event.target.value)}
            placeholder="https://example.org"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="platform-org-status">Status</Label>
          <Select
            value={fields.status}
            onValueChange={(value) => updateField('status', value as BillingEntityStatus)}
          >
            <SelectTrigger id="platform-org-status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ACTIVE">Active</SelectItem>
              <SelectItem value="INACTIVE">Inactive</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-end pb-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
            <Checkbox
              checked={fields.isDefault}
              onCheckedChange={(checked) => updateField('isDefault', checked === true)}
            />
            <span>Set as default primary organization</span>
          </label>
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving}>
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!fields.entity.trim() || Boolean(phoneInlineError) || Boolean(hotlineInlineError) || isSaving}
          loading={isSaving}
        >
          {mode === 'edit' ? 'Save Changes' : 'Create Organization'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function OrganizationFormDialog({
  open,
  onOpenChange,
  initialValues,
  mode,
  isSaving,
  onSubmit,
}: OrganizationFormDialogProps) {
  const formKey = `${mode}:${initialValues?.entity ?? 'new'}:${open ? 'open' : 'closed'}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <OrganizationFormContent
          key={formKey}
          initialValues={initialValues}
          mode={mode}
          isSaving={isSaving}
          onSubmit={onSubmit}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
