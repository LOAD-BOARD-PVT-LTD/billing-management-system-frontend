'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowLeft, Building2, ImagePlus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import {
  INVALID_BILLING_ENTITY_LOGO_URL_ERROR,
  isValidBillingEntityLogoUrl,
} from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import type {
  BillingEntityFields,
  BillingEntityStatus,
} from '@/features/administration/billing-entities/types/billing-entity.types';
import {
  INVALID_HOTLINE_NUMBER_ERROR_EN,
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';
import { resolvePublicFileUrl, uploadFile } from '@/shared/files';

const EMPTY_FIELDS: BillingEntityFields = {
  entity: '',
  registrationNumber: '',
  panNumber: '',
  contactPerson: '',
  email: '',
  phoneNumber: '',
  hotlineNumber: '',
  website: '',
  logoUrl: '',
  sanghBranch: '',
  address: '',
  status: 'ACTIVE',
  isDefault: false,
};

const LOGO_ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

const LOGO_ALLOWED_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
] as const;

const LOGO_MAX_BYTES = 5 * 1024 * 1024;

export interface OrganizationFormPanelProps {
  initialValues?: BillingEntityFields | null;
  mode: 'create' | 'edit';
  isSaving: boolean;
  onSubmit: (fields: BillingEntityFields) => Promise<void>;
  onCancel: () => void;
}

export function OrganizationFormPanel({
  initialValues,
  mode,
  isSaving,
  onSubmit,
  onCancel,
}: OrganizationFormPanelProps) {
  const tenant = useOptionalTenantContext();
  const availableTenantOptions = (tenant?.availableTenants ?? []).filter(
    (item) => item.trim() && item.trim().toLowerCase() !== 'all',
  );
  const defaultSanghBranch = (
    initialValues?.sanghBranch?.trim()
    || (
      mode === 'create'
      && tenant?.sanghBranch?.trim()
      && tenant.sanghBranch.trim().toLowerCase() !== 'all'
        ? tenant.sanghBranch.trim()
        : ''
    )
  );
  const [fields, setFields] = useState<BillingEntityFields>({
    ...EMPTY_FIELDS,
    ...(initialValues ?? {}),
    logoUrl: initialValues?.logoUrl ?? '',
    sanghBranch: defaultSanghBranch,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const [brokenLogoUrl, setBrokenLogoUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const phoneInlineError = validatePhoneNumber(fields.phoneNumber, {
    required: false,
    invalidMessage: INVALID_PHONE_NUMBER_ERROR_EN,
  });
  const hotlineInlineError = validatePhoneNumber(fields.hotlineNumber, {
    required: false,
    allowHotline: true,
    invalidMessage: INVALID_HOTLINE_NUMBER_ERROR_EN,
  });
  const initialLogoUrl = (initialValues?.logoUrl ?? '').trim();
  const logoUrlTrimmed = (fields.logoUrl ?? '').trim();
  const hasUnsavedLogoChange = logoUrlTrimmed !== initialLogoUrl;
  const logoUrlInlineError = logoUrlTrimmed && !isValidBillingEntityLogoUrl(logoUrlTrimmed)
    ? INVALID_BILLING_ENTITY_LOGO_URL_ERROR
    : null;
  const resolvedLogoPreviewUrl = !logoUrlInlineError && logoUrlTrimmed
    ? resolvePublicFileUrl(logoUrlTrimmed)
    : '';
  const showLogoPreview = Boolean(resolvedLogoPreviewUrl) && brokenLogoUrl !== resolvedLogoPreviewUrl;

  const updateField = <K extends keyof BillingEntityFields>(key: K, value: BillingEntityFields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
    if (formError) setFormError(null);
  };

  const handleLogoFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setLogoUploadError(null);
    setIsUploadingLogo(true);
    try {
      const uploaded = await uploadFile(file, {
        validation: {
          allowedMimeTypes: [...LOGO_ALLOWED_MIME_TYPES],
          allowedExtensions: [...LOGO_ALLOWED_EXTENSIONS],
          maxSizeBytes: LOGO_MAX_BYTES,
        },
      });
      setBrokenLogoUrl(null);
      updateField('logoUrl', uploaded.url);
    } catch (error) {
      setLogoUploadError(error instanceof Error ? error.message : 'Unable to upload tenant logo.');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = fields.entity.trim();
    if (!trimmedName) {
      setFormError('Organization / entity name is required.');
      return;
    }
    const validationError = phoneInlineError ?? hotlineInlineError ?? logoUrlInlineError;
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const trimmedSanghBranch = (fields.sanghBranch ?? '').trim();
    const payload: BillingEntityFields = {
      entity: trimmedName,
      registrationNumber: fields.registrationNumber.trim(),
      panNumber: fields.panNumber.trim(),
      contactPerson: fields.contactPerson.trim(),
      email: fields.email.trim(),
      phoneNumber: fields.phoneNumber.trim(),
      hotlineNumber: fields.hotlineNumber.trim(),
      website: fields.website.trim(),
      logoUrl: logoUrlTrimmed,
      ...(trimmedSanghBranch && trimmedSanghBranch.toLowerCase() !== 'all'
        ? { sanghBranch: trimmedSanghBranch }
        : {}),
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
    <Card className="rounded-xl border-border/80 bg-white shadow-none">
      <CardContent className="p-5 sm:p-6">
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-6">
          <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF6F0] text-[#EA5A29]">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-[#111215]">
                  {mode === 'edit' ? 'Edit Organization' : 'New Organization'}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {mode === 'edit'
                    ? 'Update organization identity, tenant logo, contact metadata, and operational status.'
                    : 'Register a new tenant / billing organization backed by BillingEntityResource.'}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 self-start sm:self-auto"
              onClick={onCancel}
              disabled={isSaving || isUploadingLogo}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </Button>
          </div>

          {formError ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {formError}
            </p>
          ) : null}

          <section aria-label="Tenant logo" className="rounded-xl border border-border/80 bg-slate-50/70 p-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border/80 bg-white">
                {showLogoPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={resolvedLogoPreviewUrl}
                    alt="Tenant logo preview"
                    className="h-full w-full object-contain p-1"
                    onError={() => setBrokenLogoUrl(resolvedLogoPreviewUrl)}
                  />
                ) : (
                  <Building2 className="h-7 w-7 text-slate-400" aria-hidden="true" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-[#111215]">Tenant Logo</p>
                    <p className="text-[11px] text-muted-foreground">
                      PNG, JPG, or WebP (max 5 MB). Used across platform views, sidebar, and receipts.
                    </p>
                    {hasUnsavedLogoChange ? (
                      <p className="mt-0.5 text-[11px] font-medium text-[#EA5A29]">
                        Unsaved logo change — click {mode === 'edit' ? 'Save Changes' : 'Create Organization'} to persist.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={LOGO_ALLOWED_MIME_TYPES.join(',')}
                      className="sr-only"
                      aria-label="Upload tenant logo file"
                      onChange={(event) => void handleLogoFileChange(event)}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="gap-1.5 border-[#EA5A29]/40 bg-white text-[#111215] hover:bg-[#FFF6F0]"
                      loading={isUploadingLogo}
                      disabled={isSaving || isUploadingLogo}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#EA5A29]" aria-hidden="true" />
                      {logoUrlTrimmed ? 'Change Logo' : 'Upload Logo'}
                    </Button>
                    {logoUrlTrimmed ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="gap-1 text-destructive hover:bg-destructive/5 hover:text-destructive"
                        disabled={isSaving || isUploadingLogo}
                        onClick={() => {
                          setBrokenLogoUrl(null);
                          setLogoUploadError(null);
                          updateField('logoUrl', '');
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remove Logo
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="platform-org-logo-url" className="text-[11px] text-muted-foreground">
                    Logo URL
                  </Label>
                  <Input
                    id="platform-org-logo-url"
                    value={fields.logoUrl ?? ''}
                    aria-invalid={Boolean(logoUrlInlineError)}
                    onChange={(event) => {
                      setBrokenLogoUrl(null);
                      setLogoUploadError(null);
                      updateField('logoUrl', event.target.value);
                    }}
                    placeholder="/files/tenant-logo.png or https://..."
                    className="h-8 bg-white text-xs"
                  />
                  {logoUrlInlineError ? (
                    <p role="alert" className="text-xs text-destructive">{logoUrlInlineError}</p>
                  ) : null}
                  {logoUploadError ? (
                    <p role="alert" className="text-xs text-destructive">{logoUploadError}</p>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          <div className="grid gap-4 sm:grid-cols-2">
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

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="platform-org-sangh-branch">Sangh Tenant (sanghBranch)</Label>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                {availableTenantOptions.length > 0 ? (
                  <Select
                    value={
                      fields.sanghBranch && availableTenantOptions.includes(fields.sanghBranch)
                        ? fields.sanghBranch
                        : '__custom__'
                    }
                    onValueChange={(value) => {
                      updateField('sanghBranch', value === '__custom__' ? '' : value);
                    }}
                  >
                    <SelectTrigger id="platform-org-sangh-branch-select" aria-label="Select Sangh tenant">
                      <SelectValue placeholder="Choose a Sangh tenant" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__custom__">Unassigned / Custom</SelectItem>
                      {availableTenantOptions.map((tenantOption) => (
                        <SelectItem key={tenantOption} value={tenantOption}>
                          {tenantOption}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : null}
                <Input
                  id="platform-org-sangh-branch"
                  value={fields.sanghBranch ?? ''}
                  onChange={(event) => updateField('sanghBranch', event.target.value)}
                  placeholder="e.g. Loadboard sthaniya or Lumbini-sangh"
                  className={availableTenantOptions.length === 0 ? 'sm:col-span-2' : undefined}
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Links this primary organization&apos;s logo, name, and address to the matching tenant login and receipts.
              </p>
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
                inputMode="tel"
                maxLength={PHONE_NUMBER_MAX_LENGTH}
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
                inputMode="tel"
                maxLength={PHONE_NUMBER_MAX_LENGTH}
                value={fields.hotlineNumber}
                aria-invalid={Boolean(hotlineInlineError)}
                onChange={(event) => updateField(
                  'hotlineNumber',
                  sanitizePhoneNumberInput(event.target.value, { allowHotline: true }),
                )}
                placeholder="9841234567 / 057-520670"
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

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
            <Button type="button" variant="outline" onClick={onCancel} disabled={isSaving || isUploadingLogo}>
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-[#EA5A29] text-white hover:bg-[#CE4522]"
              disabled={
                !fields.entity.trim()
                || Boolean(phoneInlineError)
                || Boolean(hotlineInlineError)
                || Boolean(logoUrlInlineError)
                || isUploadingLogo
                || isSaving
              }
              loading={isSaving}
            >
              {mode === 'edit' ? 'Save Changes' : 'Create Organization'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
