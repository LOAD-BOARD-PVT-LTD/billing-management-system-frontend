'use client';

import { CheckCircle2, Plus, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  type ReceiptTemplatePreset,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import { resolvePublicFileUrl } from '@/shared/files';
import { cn } from '@/utils/cn';

export const RECEIPT_TEMPLATE_PRESETS: ReadonlyArray<{
  value: ReceiptTemplatePreset;
  label: string;
  description: string;
}> = [
  {
    value: 'classic_standard',
    label: 'Classic Standard',
    description: 'Clean header rule matching the standard A4 landscape receipt format.',
  },
  {
    value: 'modern_bordered',
    label: 'Modern Bordered',
    description: 'Framed receipt header box with double accent divider line.',
  },
  {
    value: 'compact_thermal',
    label: 'Compact Official',
    description: 'Tighter vertical header spacing for concise single-copy printing.',
  },
];

export interface ReceiptTemplateEditorProps {
  template: ReceiptTemplateSettings;
  onChange: (updater: (current: ReceiptTemplateSettings) => ReceiptTemplateSettings) => void;
  disabled?: boolean;
  organizationName?: string;
  officeAddress?: string;
  logoUrl?: string;
  panNumber?: string;
  registrationNumber?: string;
  idPrefix?: string;
  footerActionSlot?: React.ReactNode;
}

export function ReceiptTemplateEditor({
  template,
  onChange,
  disabled = false,
  organizationName,
  officeAddress,
  logoUrl,
  panNumber,
  registrationNumber,
  idPrefix = 'receipt-template',
  footerActionSlot,
}: ReceiptTemplateEditorProps) {
  const previewName = (
    template.organizationNameOverride.trim()
    || organizationName?.trim()
    || 'संस्थाको नाम'
  );
  const previewAddress = (
    template.officeAddressOverride.trim()
    || officeAddress?.trim()
    || 'मुख्य कार्यालयको ठेगाना'
  );
  const previewTitle = (
    template.receiptTitle.trim()
    || DEFAULT_RECEIPT_TEMPLATE_SETTINGS.receiptTitle
  );
  const rawLogoUrl = logoUrl?.trim() ?? '';
  const isBlobPreview = rawLogoUrl.startsWith('blob:');
  const previewLogoUrl = rawLogoUrl
    ? (isBlobPreview ? rawLogoUrl : resolvePublicFileUrl(rawLogoUrl))
    : '';

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(19rem,0.8fr)]">
      <div className="space-y-5">
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-[#111215]">Template Layout Preset</Label>
          <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Receipt template layout preset">
            {RECEIPT_TEMPLATE_PRESETS.map((preset) => {
              const selected = template.layout === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => onChange((current) => ({ ...current, layout: preset.value }))}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors',
                    selected
                      ? 'border-[#EA5A29] bg-[#FFF6F0]'
                      : 'border-border/80 bg-white hover:bg-slate-50',
                    disabled && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111215]">{preset.label}</span>
                    {selected ? <CheckCircle2 className="h-3.5 w-3.5 text-[#EA5A29]" aria-hidden="true" /> : null}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{preset.description}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-title`} className="text-xs">Receipt Title *</Label>
            <Input
              id={`${idPrefix}-title`}
              value={template.receiptTitle}
              disabled={disabled}
              onChange={(event) => onChange((current) => ({ ...current, receiptTitle: event.target.value }))}
              placeholder="नगदी रसिद"
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-purpose`} className="text-xs">Purpose Subtitle</Label>
            <Input
              id={`${idPrefix}-purpose`}
              value={template.organizationPurpose}
              disabled={disabled}
              onChange={(event) => onChange((current) => ({ ...current, organizationPurpose: event.target.value }))}
              placeholder="सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क"
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-name-override`} className="text-xs">
              Organization Name Override
            </Label>
            <Input
              id={`${idPrefix}-name-override`}
              value={template.organizationNameOverride}
              disabled={disabled}
              onChange={(event) => onChange((current) => ({ ...current, organizationNameOverride: event.target.value }))}
              placeholder={organizationName || 'Uses Primary Entity name'}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-address-override`} className="text-xs">
              Office Address Override
            </Label>
            <Input
              id={`${idPrefix}-address-override`}
              value={template.officeAddressOverride}
              disabled={disabled}
              onChange={(event) => onChange((current) => ({ ...current, officeAddressOverride: event.target.value }))}
              placeholder={officeAddress || 'Uses Primary Entity address'}
              className="h-9 text-xs"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${idPrefix}-regional`} className="text-xs">Regional Office Line</Label>
            <Input
              id={`${idPrefix}-regional`}
              value={template.regionalOfficeText}
              disabled={disabled}
              onChange={(event) => onChange((current) => ({ ...current, regionalOfficeText: event.target.value }))}
              placeholder="e.g. (शाखा कार्यालयहरू: बुटवल, भैरहवा, कपिलवस्तु)"
              className="h-9 text-xs"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-[#111215]">Visible Header Fields</Label>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {([
              ['showLogo', 'Show Tenant Logo'],
              ['showPanNumber', 'Show PAN Number'],
              ['showRegistrationNumber', 'Show Registration Number'],
              ['showBranchContacts', 'Show Branch Contact Numbers'],
            ] as const).map(([key, label]) => (
              <label
                key={key}
                className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-slate-50/70 px-3 py-2 text-xs"
              >
                <Checkbox
                  checked={template[key]}
                  disabled={disabled}
                  onCheckedChange={(checked) => onChange((current) => ({
                    ...current,
                    [key]: checked === true,
                  }))}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Label className="text-xs font-semibold text-[#111215]">Contact Branches (Header Right)</Label>
              <p className="text-[11px] text-muted-foreground">
                Leave empty to use the tenant&apos;s active branch phone numbers automatically.
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1"
              disabled={disabled}
              onClick={() => onChange((current) => ({
                ...current,
                contactBranches: [...current.contactBranches, { name: '', phones: '' }],
              }))}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Contact
            </Button>
          </div>
          {template.contactBranches.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border/80 bg-slate-50/60 px-3 py-2.5 text-[11px] text-muted-foreground">
              No custom contact lines configured.
            </p>
          ) : (
            <div className="space-y-2">
              {template.contactBranches.map((entry, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
                  <Input
                    value={entry.name}
                    disabled={disabled}
                    placeholder="Branch (e.g. बुटवल)"
                    aria-label={`Contact branch name ${index + 1}`}
                    onChange={(event) => onChange((current) => ({
                      ...current,
                      contactBranches: current.contactBranches.map((row, rowIndex) => (
                        rowIndex === index ? { ...row, name: event.target.value } : row
                      )),
                    }))}
                    className="h-8 text-xs"
                  />
                  <Input
                    value={entry.phones}
                    disabled={disabled}
                    placeholder="Phones (e.g. 071-555111, 9841234567)"
                    aria-label={`Contact branch phones ${index + 1}`}
                    onChange={(event) => onChange((current) => ({
                      ...current,
                      contactBranches: current.contactBranches.map((row, rowIndex) => (
                        rowIndex === index ? { ...row, phones: event.target.value } : row
                      )),
                    }))}
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`Remove contact branch ${index + 1}`}
                    onClick={() => onChange((current) => ({
                      ...current,
                      contactBranches: current.contactBranches.filter((_, rowIndex) => rowIndex !== index),
                    }))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-footer-note`} className="text-xs">Footer Note (Optional)</Label>
          <Textarea
            id={`${idPrefix}-footer-note`}
            value={template.footerNote}
            disabled={disabled}
            maxLength={240}
            rows={2}
            onChange={(event) => onChange((current) => ({ ...current, footerNote: event.target.value }))}
            placeholder="Optional note printed beneath signature / issued-by details"
            className="text-xs"
          />
        </div>

        {footerActionSlot}
      </div>

      <aside aria-label="Receipt header live preview" className="space-y-2">
        <p className="text-xs font-semibold text-[#111215]">Live Receipt Header Preview</p>
        <div className="rounded-xl border border-border/80 bg-slate-50/70 p-4">
          <div
            className={cn(
              'rounded-lg bg-white p-4 text-slate-900 shadow-xs',
              template.layout === 'modern_bordered'
                ? 'border-2 border-slate-800'
                : 'border border-slate-300',
              template.layout === 'compact_thermal' && 'p-3',
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                {template.showRegistrationNumber && registrationNumber ? (
                  <p className="text-[10px] text-slate-700">द.नं. {registrationNumber}</p>
                ) : null}
                {template.showLogo ? (
                  previewLogoUrl ? (
                    isBlobPreview ? (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-white">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={previewLogoUrl}
                          alt={`${previewName} logo`}
                          className="h-full w-full object-contain p-0.5"
                        />
                      </span>
                    ) : (
                      <TenantLogoAvatar
                        logoUrl={previewLogoUrl}
                        name={previewName}
                        size="lg"
                        tone="light"
                      />
                    )
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-slate-300 text-[9px] text-slate-400">
                      No Logo
                    </div>
                  )
                ) : null}
              </div>

              <div className="min-w-0 flex-1 text-center">
                <p className={cn('font-bold leading-snug text-slate-900', template.layout === 'compact_thermal' ? 'text-sm' : 'text-base')}>
                  {previewName}
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-slate-700">{previewAddress}</p>
                {template.regionalOfficeText.trim() ? (
                  <p className="mt-0.5 text-[10px] text-slate-600">{template.regionalOfficeText.trim()}</p>
                ) : null}
                {template.organizationPurpose.trim() ? (
                  <p className="mt-0.5 text-[10px] text-slate-700">{template.organizationPurpose.trim()}</p>
                ) : null}
                <p className="mt-1 text-xs font-bold text-slate-900">{previewTitle}</p>
              </div>

              {template.showBranchContacts && template.contactBranches.some((entry) => entry.name.trim() || entry.phones.trim()) ? (
                <div className="max-w-28 shrink-0 text-right text-[9px] leading-tight text-slate-700">
                  <p className="font-semibold">सम्पर्क नम्बरहरू:</p>
                  {template.contactBranches
                    .filter((entry) => entry.name.trim() || entry.phones.trim())
                    .map((entry, idx) => (
                      <p key={idx} className="truncate">
                        {[entry.name.trim(), entry.phones.trim()].filter(Boolean).join(': ')}
                      </p>
                    ))}
                </div>
              ) : null}
            </div>

            <div
              className={cn(
                'mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 text-[10px] font-semibold text-slate-800',
                template.layout === 'modern_bordered'
                  ? 'border-t-2 border-double border-slate-800'
                  : 'border-t border-slate-700',
              )}
            >
              <span>बिल नं. ०१.००१</span>
              {template.showPanNumber && panNumber ? <span>पान नं. {panNumber}</span> : null}
              <span>मिति २०८३/०९/१४</span>
            </div>

            {template.footerNote.trim() ? (
              <p className="mt-3 border-t border-dashed border-slate-300 pt-2 text-center text-[10px] text-slate-600">
                {template.footerNote.trim()}
              </p>
            ) : null}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Saved directly to this tenant&apos;s <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">SettingResource</code> and applied to preview, print, and PDF downloads.
          </p>
        </div>
      </aside>
    </div>
  );
}
