'use client';

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Building2, FileText, ImagePlus, Info, Trash2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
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
  TENANT_LOGO_ALLOWED_EXTENSIONS,
  TENANT_LOGO_ALLOWED_MIME_TYPES,
  TENANT_LOGO_MAX_SIZE_BYTES,
  uploadTenantSanghLogo,
} from '@/features/platform/api/platform-logo.api';
import { ReceiptTemplateEditor } from '@/features/platform/components/ReceiptTemplateEditor';
import {
  normalizeSanghCode,
  sanitizeSanghCodeInput,
  validateSanghCode,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import { validateReceiptTemplateSettings } from '@/features/settings/api/receipt-template.api';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { useReceiptTemplateSettings } from '@/features/settings/hooks/useReceiptTemplateSettings';
import { bootstrapKeys, settingsKeys } from '@/lib/query/query-keys';
import {
  INVALID_HOTLINE_NUMBER_ERROR_EN,
  INVALID_PHONE_NUMBER_ERROR_EN,
  PHONE_NUMBER_MAX_LENGTH,
  sanitizePhoneNumberInput,
  validatePhoneNumber,
} from '@/lib/validation/phone';
import { resolvePublicFileUrl, uploadFile, validateFile } from '@/shared/files';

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

export interface OrganizationFormPanelProps {
  initialValues?: BillingEntityFields | null;
  mode: 'create' | 'edit';
  isSaving: boolean;
  sanghBranch?: string;
  onSubmit: (fields: BillingEntityFields) => Promise<void>;
  onSaved?: () => void;
  onCancel: () => void;
}

function revokeObjectUrlSafely(url: string | null) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function OrganizationFormPanel({
  initialValues,
  mode,
  isSaving,
  sanghBranch,
  onSubmit,
  onSaved,
  onCancel,
}: OrganizationFormPanelProps) {
  const queryClient = useQueryClient();
  const tenant = useOptionalTenantContext();
  const availableTenantOptions = (tenant?.availableTenants ?? []).filter(
    (item) => item.trim() && item.trim().toLowerCase() !== 'all',
  );
  const initialBranch = initialValues?.sanghBranch?.trim() || sanghBranch?.trim() || '';
  const defaultSanghBranch = (
    (initialBranch && initialBranch.toLowerCase() !== 'all' ? initialBranch : '')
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoPreviewUrl, setPendingLogoPreviewUrl] = useState<string | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const [brokenLogoUrl, setBrokenLogoUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    previewUrlRef.current = pendingLogoPreviewUrl;
  }, [pendingLogoPreviewUrl]);

  useEffect(() => () => {
    revokeObjectUrlSafely(previewUrlRef.current);
  }, []);

  const rawEffectiveBranch = fields.sanghBranch?.trim() || sanghBranch?.trim() || '';
  const effectiveSanghBranch = (
    rawEffectiveBranch && rawEffectiveBranch.toLowerCase() !== 'all'
      ? rawEffectiveBranch
      : ''
  );
  const canEditReceiptTemplate = mode === 'edit' && Boolean(effectiveSanghBranch);
  const templateTenantKey = effectiveSanghBranch || 'default';

  const templateQuery = useReceiptTemplateSettings({
    enabled: canEditReceiptTemplate,
    sanghBranch: effectiveSanghBranch || undefined,
  });
  const sanghCodeQuery = useGroupedSettingsQuery(
    (doc) => doc.settings.sanghCode ?? '',
    {
      enabled: canEditReceiptTemplate,
      sanghBranch: effectiveSanghBranch || undefined,
    },
  );
  const [sanghCodeDraftState, setSanghCodeDraftState] = useState<{
    tenantKey: string;
    value: string;
  } | null>(null);
  const savedSanghCode = normalizeSanghCode(sanghCodeQuery.data ?? '');
  const activeSanghCode = (
    sanghCodeDraftState && sanghCodeDraftState.tenantKey === templateTenantKey
      ? sanghCodeDraftState.value
      : savedSanghCode
  );
  const normalizedActiveSanghCode = normalizeSanghCode(activeSanghCode);
  const hasUnsavedSanghCodeChange = Boolean(
    canEditReceiptTemplate
    && sanghCodeDraftState
    && sanghCodeDraftState.tenantKey === templateTenantKey
    && normalizedActiveSanghCode !== savedSanghCode,
  );
  const sanghCodeInlineError = (
    canEditReceiptTemplate && (hasUnsavedSanghCodeChange || activeSanghCode.length > 0)
      ? validateSanghCode(activeSanghCode)
      : null
  );
  const [templateDraftState, setTemplateDraftState] = useState<{
    tenantKey: string;
    value: ReceiptTemplateSettings;
  } | null>(null);

  const savedTemplate = templateQuery.template;
  const activeTemplate = (
    templateDraftState && templateDraftState.tenantKey === templateTenantKey
      ? templateDraftState.value
      : savedTemplate
  );
  const hasUnsavedTemplateChanges = Boolean(
    canEditReceiptTemplate
    && templateDraftState
    && templateDraftState.tenantKey === templateTenantKey
    && JSON.stringify(templateDraftState.value) !== JSON.stringify(savedTemplate),
  );

  const updateTemplateDraft = (
    updater: (current: ReceiptTemplateSettings) => ReceiptTemplateSettings,
  ) => {
    if (formError) setFormError(null);
    setTemplateDraftState((previous) => {
      const base = (
        previous && previous.tenantKey === templateTenantKey
          ? previous.value
          : savedTemplate
      );
      return {
        tenantKey: templateTenantKey,
        value: updater({
          ...base,
          contactBranches: base.contactBranches.map((entry) => ({ ...entry })),
          noticeLines: [...base.noticeLines],
        }),
      };
    });
  };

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
  const hasUnsavedLogoChange = Boolean(pendingLogoFile) || logoUrlTrimmed !== initialLogoUrl;
  const logoUrlInlineError = !pendingLogoFile && logoUrlTrimmed && !isValidBillingEntityLogoUrl(logoUrlTrimmed)
    ? INVALID_BILLING_ENTITY_LOGO_URL_ERROR
    : null;
  const resolvedLogoPreviewUrl = pendingLogoPreviewUrl
    || (!logoUrlInlineError && logoUrlTrimmed ? resolvePublicFileUrl(logoUrlTrimmed) : '');
  const showLogoPreview = Boolean(resolvedLogoPreviewUrl) && brokenLogoUrl !== resolvedLogoPreviewUrl;
  const isBusy = isSaving || isSubmitting;

  const updateField = <K extends keyof BillingEntityFields>(key: K, value: BillingEntityFields[K]) => {
    setFields((current) => ({ ...current, [key]: value }));
    if (formError) setFormError(null);
  };

  const clearPendingLogo = () => {
    revokeObjectUrlSafely(pendingLogoPreviewUrl);
    setPendingLogoPreviewUrl(null);
    setPendingLogoFile(null);
  };

  const handleLogoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setLogoUploadError(null);
    const validationError = validateFile(file, {
      allowedMimeTypes: [...TENANT_LOGO_ALLOWED_MIME_TYPES],
      allowedExtensions: [...TENANT_LOGO_ALLOWED_EXTENSIONS],
      maxSizeBytes: TENANT_LOGO_MAX_SIZE_BYTES,
    });
    if (validationError) {
      setLogoUploadError(validationError.message);
      return;
    }

    revokeObjectUrlSafely(pendingLogoPreviewUrl);
    const objectUrl = (
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(file)
        : null
    );
    setPendingLogoFile(file);
    setPendingLogoPreviewUrl(objectUrl);
    setLogoRemoved(false);
    setBrokenLogoUrl(null);
    if (formError) setFormError(null);
  };

  const handleCancelClick = () => {
    clearPendingLogo();
    setTemplateDraftState(null);
    setLogoUploadError(null);
    setFormError(null);
    onCancel();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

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

    if (canEditReceiptTemplate) {
      if (hasUnsavedSanghCodeChange || activeSanghCode.length > 0) {
        const codeError = validateSanghCode(activeSanghCode);
        if (codeError) {
          setFormError(codeError);
          return;
        }
      }
      const templateValidationError = validateReceiptTemplateSettings(activeTemplate);
      if (templateValidationError) {
        setFormError(templateValidationError);
        return;
      }
    }

    setFormError(null);
    setLogoUploadError(null);
    setIsSubmitting(true);

    try {
      let resolvedLogoUrl = logoUrlTrimmed;
      if (pendingLogoFile) {
        try {
          const uploaded = effectiveSanghBranch
            ? await uploadTenantSanghLogo({
                sanghBranch: effectiveSanghBranch,
                file: pendingLogoFile,
              })
            : await uploadFile(pendingLogoFile, {
                validation: {
                  allowedMimeTypes: [...TENANT_LOGO_ALLOWED_MIME_TYPES],
                  allowedExtensions: [...TENANT_LOGO_ALLOWED_EXTENSIONS],
                  maxSizeBytes: TENANT_LOGO_MAX_SIZE_BYTES,
                },
              });
          resolvedLogoUrl = uploaded.url.trim();
          clearPendingLogo();
          setBrokenLogoUrl(null);
          setFields((current) => ({ ...current, logoUrl: resolvedLogoUrl }));
        } catch (uploadError) {
          const message = uploadError instanceof Error ? uploadError.message : 'Unable to upload tenant logo.';
          setLogoUploadError(message);
          setFormError(message);
          return;
        }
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
        logoUrl: resolvedLogoUrl,
        ...(effectiveSanghBranch ? { sanghBranch: effectiveSanghBranch } : {}),
        address: fields.address.trim(),
        status: fields.status,
        isDefault: fields.isDefault,
      };

      try {
        await onSubmit(payload);
      } catch (entityError) {
        setFormError(entityError instanceof Error ? entityError.message : 'Unable to save organization.');
        return;
      }

      if (canEditReceiptTemplate) {
        const shouldClearSettingsLogo = !resolvedLogoUrl && (logoRemoved || Boolean(initialLogoUrl));
        const nextSanghCode = normalizedActiveSanghCode || undefined;
        try {
          await templateQuery.save(activeTemplate, {
            clearLogoUrl: shouldClearSettingsLogo,
            ...(nextSanghCode ? { sanghCode: nextSanghCode } : {}),
          });
          setTemplateDraftState(null);
          setSanghCodeDraftState(null);
        } catch (templateError) {
          const message = templateError instanceof Error ? templateError.message : 'Unable to save receipt template.';
          setFormError(`Organization details saved, but receipt template save failed: ${message}`);
          return;
        }
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
      ]);
      onSaved?.();
    } finally {
      setIsSubmitting(false);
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
                    ? 'Update organization identity, tenant logo, receipt template, contact metadata, and operational status.'
                    : 'Register a new tenant / billing organization backed by BillingEntityResource.'}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 self-start sm:self-auto"
              onClick={handleCancelClick}
              disabled={isBusy}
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
                      PNG, JPG, GIF, or WebP (max 5 MB). Selected files upload when you save changes.
                    </p>
                    {hasUnsavedLogoChange ? (
                      <p className="mt-0.5 text-[11px] font-medium text-[#EA5A29]">
                        {pendingLogoFile
                          ? `Ready to upload (${pendingLogoFile.name}) — click ${mode === 'edit' ? 'Save Changes' : 'Create Organization'} to persist.`
                          : `Unsaved logo change — click ${mode === 'edit' ? 'Save Changes' : 'Create Organization'} to persist.`}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept={TENANT_LOGO_ALLOWED_MIME_TYPES.join(',')}
                      className="sr-only"
                      aria-label="Upload tenant logo file"
                      onChange={handleLogoFileChange}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="gap-1.5 border-[#EA5A29]/40 bg-white text-[#111215] hover:bg-[#FFF6F0]"
                      disabled={isBusy}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#EA5A29]" aria-hidden="true" />
                      {logoUrlTrimmed || pendingLogoFile ? 'Change Logo' : 'Upload Logo'}
                    </Button>
                    {logoUrlTrimmed || pendingLogoFile ? (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="gap-1 text-destructive hover:bg-destructive/5 hover:text-destructive"
                        disabled={isBusy}
                        onClick={() => {
                          clearPendingLogo();
                          setBrokenLogoUrl(null);
                          setLogoUploadError(null);
                          setLogoRemoved(true);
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
                      clearPendingLogo();
                      setBrokenLogoUrl(null);
                      setLogoUploadError(null);
                      const nextValue = event.target.value;
                      setLogoRemoved(nextValue.trim() === '' && Boolean(initialLogoUrl));
                      updateField('logoUrl', nextValue);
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

            {mode === 'edit' && canEditReceiptTemplate ? (
              <div className="space-y-1.5 sm:col-span-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor="platform-org-sangh-code">Tenant Sangh Code (sanghCode)</Label>
                  {savedSanghCode ? (
                    <Badge variant="outline" size="sm" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800">
                      Configured: {savedSanghCode}
                    </Badge>
                  ) : (
                    <Badge variant="outline" size="sm" className="border-amber-200 bg-amber-50 text-[10px] text-amber-900">
                      Not set
                    </Badge>
                  )}
                </div>
                <Input
                  id="platform-org-sangh-code"
                  value={activeSanghCode}
                  disabled={isBusy}
                  maxLength={16}
                  aria-invalid={Boolean(sanghCodeInlineError)}
                  onChange={(event) => {
                    if (formError) setFormError(null);
                    setSanghCodeDraftState({
                      tenantKey: templateTenantKey,
                      value: sanitizeSanghCodeInput(event.target.value),
                    });
                  }}
                  placeholder="e.g. NRB, LMB, PKR"
                  className="max-w-xs font-mono text-xs uppercase tracking-wider"
                />
                {sanghCodeInlineError ? (
                  <p role="alert" className="text-xs text-destructive">{sanghCodeInlineError}</p>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    Saved in <code className="font-mono text-[10px]">SettingResource.inner_content.sanghCode</code> for member creation. Preview:{' '}
                    <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px]">
                      {(normalizedActiveSanghCode && !validateSanghCode(activeSanghCode) ? normalizedActiveSanghCode : 'CODE')}-BRANCH-1
                    </code>
                  </p>
                )}
              </div>
            ) : null}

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

          {mode === 'edit' ? (
            <section
              aria-label="Billing receipt template"
              className="space-y-4 rounded-xl border border-border/80 bg-white p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
                <div className="flex items-start gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[#111215]">Billing Receipt Template</h3>
                      {effectiveSanghBranch ? (
                        <Badge variant="outline" size="sm" className="text-[10px]">
                          {effectiveSanghBranch}
                        </Badge>
                      ) : null}
                      {hasUnsavedTemplateChanges ? (
                        <Badge variant="outline" size="sm" className="border-[#EA5A29]/40 bg-[#FFF6F0] text-[10px] text-[#EA5A29]">
                          Unsaved template edits
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Configure the receipt header, layout preset, and contacts saved together with this organization.
                    </p>
                  </div>
                </div>
              </div>

              {!canEditReceiptTemplate ? (
                <div
                  role="note"
                  className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900"
                >
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Assign a Sangh tenant (<code className="font-mono text-[11px]">sanghBranch</code>) above first to edit and save this organization&apos;s billing receipt template.
                  </span>
                </div>
              ) : (
                <>
                  {templateQuery.error ? (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                    >
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{templateQuery.error}</span>
                    </div>
                  ) : null}
                  <ReceiptTemplateEditor
                    idPrefix="org-form-receipt-template"
                    template={activeTemplate}
                    onChange={updateTemplateDraft}
                    disabled={isBusy}
                    organizationName={fields.entity}
                    officeAddress={fields.address}
                    email={fields.email}
                    logoUrl={resolvedLogoPreviewUrl}
                    panNumber={fields.panNumber}
                    registrationNumber={fields.registrationNumber}
                  />
                </>
              )}
            </section>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-4">
            <Button type="button" variant="outline" onClick={handleCancelClick} disabled={isBusy}>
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
                || isBusy
              }
              loading={isBusy}
            >
              {mode === 'edit' ? 'Save Changes' : 'Create Organization'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
