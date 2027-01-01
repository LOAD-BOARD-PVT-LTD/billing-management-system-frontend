'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { OrganizationBranch } from '@/constants/organization';
import type { SavedBill } from '@/features/billing/model/bill.types';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { createBillPreviewPdf } from '@/features/receipts/services/receipt-document.service';
import {
  DEFAULT_RECEIPT_TEMPLATE_SETTINGS,
  LUMBINI_DEFAULT_NOTICE_LINES,
  getDefaultReceiptPageSize,
  type ReceiptPageSize,
  type ReceiptTemplatePreset,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import { resolvePublicFileUrl } from '@/shared/files';
import { cn } from '@/utils/cn';
import { toNepaliDigits } from '@/utils/numbers';

export const RECEIPT_TEMPLATE_PRESETS: ReadonlyArray<{
  value: ReceiptTemplatePreset;
  label: string;
  badge?: string;
  description: string;
}> = [
  {
    value: 'classic_standard',
    label: 'Classic Standard',
    description: 'Clean header rule sized precisely for ISO A5 landscape (210 × 148 mm) receipt paper.',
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
  {
    value: 'lumbini_official',
    label: 'Lumbini Official',
    badge: 'Blue Framed',
    description: '3-column bordered header, royal-blue title pill, 6-column table, watermark & नोट box.',
  },
];

const SAMPLE_PREVIEW_BILL: SavedBill = {
  id: 'preview-sample-bill',
  receiptNumber: '1.4237',
  createdAt: '2026-04-27T06:15:00.000Z',
  content: {
    billingType: 'MEMBERSHIP',
    fiscalYear: '2083/84',
    fiscalYearName: '2083/84',
    billingDate: '2083-01-14',
    periodStart: '2083-10-01',
    periodEnd: '2083-10-29',
    billingMonths: 1,
    paymentMethod: 'अनलाइन',
    note: 'सिटिजन बैंक',
    subtotal: 2500,
    discount: 0,
    total: 2500,
    branch: {
      id: 'preview-main',
      name: 'मुख्य शाखा',
      BranchCode: '1',
      address: 'सिद्धार्थनगर-८, भैरहवा',
      phone: '',
      contactPerson: 'Bishnu kandel',
    },
    createdBy: {
      id: 'preview-user',
      name: 'Bishnu kandel',
      username: 'bishnu',
    },
    vehicle: {
      id: 'preview-vehicle',
      vehicleNumber: 'LU-2-KHA-2736',
      vehicleType: 'Tipper 6 wheeler 10 Ton',
      ownerName: 'Santoshi Pandey',
      phone: '9842787778',
      address: 'Lumbini Province (P5), Rupandehi',
    },
    items: [
      {
        feeHeadId: 'preview-fee-1',
        title: 'मासिक दुर्घटना शुल्क',
        billingEntityId: 'preview-entity',
        billingEntity: 'मुख्य संस्था',
        ruleId: null,
        amount: 2500,
        billingMonths: 1,
        period: 'MONTH',
      },
    ],
  },
};

function PresetThumbnail({ preset }: { preset: ReceiptTemplatePreset }) {
  if (preset === 'lumbini_official') {
    return (
      <div className="mt-2 rounded border border-[#ADB9CE] bg-white p-1.5" aria-hidden="true">
        <div className="grid grid-cols-[12px_1fr_20px] gap-1 border-b border-[#ADB9CE] pb-1">
          <div className="h-3.5 rounded-full border border-[#ADB9CE] bg-[#EDF1F8]" />
          <div className="space-y-0.5 pt-0.5">
            <div className="mx-auto h-1.5 w-3/4 rounded-xs bg-[#24478F]" />
            <div className="mx-auto h-1 w-1/2 rounded-xs bg-slate-300" />
          </div>
          <div className="space-y-0.5 pt-0.5">
            <div className="h-1 w-full rounded-xs bg-[#24478F]/70" />
            <div className="h-1 w-4/5 rounded-xs bg-slate-300" />
          </div>
        </div>
        <div className="my-1 flex items-center justify-between border-b border-[#ADB9CE] pb-1">
          <div className="h-1 w-6 rounded-xs bg-slate-300" />
          <div className="h-2.5 w-10 rounded-xs bg-[#24478F]" />
          <div className="h-1 w-6 rounded-xs bg-slate-300" />
        </div>
        <div className="h-2.5 rounded-xs border border-[#ADB9CE] bg-[#EDF1F8]" />
        <div className="mt-1 grid grid-cols-[12px_1fr] border border-[#ADB9CE]">
          <div className="h-2 bg-[#24478F]" />
          <div className="h-2 bg-white" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'mt-2 rounded bg-white p-1.5',
        preset === 'modern_bordered' ? 'border-2 border-slate-700' : 'border border-slate-200',
      )}
      aria-hidden="true"
    >
      <div
        className={cn(
          'flex items-center justify-between gap-1 pb-1',
          preset === 'modern_bordered'
            ? 'border-b-2 border-double border-slate-700'
            : 'border-b border-slate-400',
          preset === 'compact_thermal' && 'pb-0.5',
        )}
      >
        <div className="h-3 w-3 rounded-full bg-slate-200" />
        <div className="flex-1 space-y-0.5">
          <div className="mx-auto h-1.5 w-2/3 rounded-xs bg-slate-700" />
          <div className="mx-auto h-1 w-1/2 rounded-xs bg-slate-300" />
        </div>
        <div className="h-2 w-5 rounded-xs bg-slate-200" />
      </div>
      <div className={cn('space-y-0.5', preset === 'compact_thermal' ? 'mt-1' : 'mt-1.5')}>
        <div className="h-1.5 w-full rounded-xs bg-slate-200" />
        <div className="h-2 w-full rounded-xs border border-slate-300 bg-slate-50" />
      </div>
    </div>
  );
}

function parseTemplateContacts(template: ReceiptTemplateSettings): OrganizationBranch[] {
  return template.contactBranches
    .map((entry) => ({
      name: entry.name.trim(),
      phoneNumbers: entry.phones
        .split(/[,/]+/u)
        .map((phone) => phone.trim())
        .filter(Boolean),
    }))
    .filter((entry) => entry.phoneNumbers.length > 0);
}

function formatLumbiniPreviewContactLines(contacts: readonly OrganizationBranch[]): string[] {
  if (contacts.length === 0) return [];
  if (contacts.length === 1) {
    return contacts[0].phoneNumbers.map((phone, index) => (
      `${index === 0 ? 'फोन' : '"'} : ${toNepaliDigits(phone)}`
    ));
  }
  return contacts.map((entry) => {
    const phones = entry.phoneNumbers.map((phone) => toNepaliDigits(phone)).join(', ');
    return entry.name ? `${entry.name}: ${phones}` : phones;
  });
}

export interface ReceiptTemplateEditorProps {
  template: ReceiptTemplateSettings;
  onChange: (updater: (current: ReceiptTemplateSettings) => ReceiptTemplateSettings) => void;
  disabled?: boolean;
  organizationName?: string;
  officeAddress?: string;
  email?: string;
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
  email,
  logoUrl,
  panNumber,
  registrationNumber,
  idPrefix = 'receipt-template',
  footerActionSlot,
}: ReceiptTemplateEditorProps) {
  const [previewMode, setPreviewMode] = useState<'html' | 'pdf'>('html');
  const [isWidePreview, setIsWidePreview] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfPreviewError, setPdfPreviewError] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const pdfRevokeRef = useRef<(() => void) | null>(null);

  useEffect(() => () => {
    pdfRevokeRef.current?.();
    pdfRevokeRef.current = null;
  }, []);

  const previewName = (
    template.organizationNameOverride.trim()
    || organizationName?.trim()
    || 'संस्थाको नाम'
  );
  const previewEnglishName = template.organizationNameEnglish.trim();
  const previewAddress = (
    template.officeAddressOverride.trim()
    || officeAddress?.trim()
    || 'मुख्य कार्यालयको ठेगाना'
  );
  const previewEmail = template.emailOverride.trim() || email?.trim() || '';
  const previewTitle = (
    template.receiptTitle.trim()
    || DEFAULT_RECEIPT_TEMPLATE_SETTINGS.receiptTitle
  );
  const previewNoticeTitle = template.noticeTitle.trim() || 'नोट:';
  const previewNoticeLines = template.noticeLines.map((line) => line.trim()).filter(Boolean);
  const rawLogoUrl = logoUrl?.trim() ?? '';
  const isBlobPreview = rawLogoUrl.startsWith('blob:');
  const previewLogoUrl = rawLogoUrl
    ? (isBlobPreview ? rawLogoUrl : resolvePublicFileUrl(rawLogoUrl))
    : '';
  const parsedContacts = parseTemplateContacts(template);
  const lumbiniContactLines = formatLumbiniPreviewContactLines(parsedContacts);
  const activeNoticeLines = previewNoticeLines.length > 0
    ? previewNoticeLines
    : (template.footerNote.trim() ? [template.footerNote.trim()] : []);

  const generatePdfPreview = async () => {
    setPreviewMode('pdf');
    setIsGeneratingPdf(true);
    setPdfPreviewError(null);
    try {
      const branding: Partial<CompanyBrandingOptions> = {
        name: previewName,
        ...(previewEnglishName ? { organizationNameEnglish: previewEnglishName } : {}),
        officeAddress: previewAddress,
        regionalOfficeText: template.regionalOfficeText.trim(),
        organizationPurpose: template.organizationPurpose.trim(),
        ...(previewEmail ? { email: previewEmail } : {}),
        ...(previewLogoUrl ? { logoUrl: previewLogoUrl } : {}),
        ...(panNumber?.trim() ? { panNumber: panNumber.trim() } : {}),
        ...(registrationNumber?.trim() ? { registrationNumber: registrationNumber.trim() } : {}),
        receiptTitle: previewTitle,
        layout: template.layout,
        pageSize: template.pageSize,
        showLogo: template.showLogo,
        showPanNumber: template.showPanNumber,
        showRegistrationNumber: template.showRegistrationNumber,
        showBranchContacts: template.showBranchContacts,
        showWatermark: template.showWatermark,
        ...(parsedContacts.length > 0 ? { contactBranches: parsedContacts } : {}),
        noticeTitle: previewNoticeTitle,
        ...(previewNoticeLines.length > 0 ? { noticeLines: previewNoticeLines } : {}),
        ...(template.footerNote.trim() ? { footerNote: template.footerNote.trim() } : {}),
      };

      const output = await createBillPreviewPdf(SAMPLE_PREVIEW_BILL, {
        copies: 1,
        branding,
        branches: [],
        showCopyLabel: false,
      });

      pdfRevokeRef.current?.();
      pdfRevokeRef.current = output.revoke;
      setPdfPreviewUrl(output.url);
    } catch (error) {
      setPdfPreviewError(
        error instanceof Error ? error.message : 'Unable to generate PDF preview.',
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleLoadLumbiniNotices = () => {
    onChange((current) => ({
      ...current,
      noticeTitle: current.noticeTitle.trim() || 'नोट:',
      noticeLines: [...LUMBINI_DEFAULT_NOTICE_LINES],
    }));
  };

  const renderLogoElement = (className: string) => {
    if (!template.showLogo) return null;
    if (previewLogoUrl) {
      if (isBlobPreview) {
        return (
          <span className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-white', className)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewLogoUrl}
              alt={`${previewName} logo`}
              className="h-full w-full object-contain p-0.5"
            />
          </span>
        );
      }
      return (
        <TenantLogoAvatar
          logoUrl={previewLogoUrl}
          name={previewName}
          size="lg"
          tone="light"
        />
      );
    }
    return (
      <div className={cn('flex items-center justify-center rounded-lg border border-dashed border-slate-300 text-[9px] text-slate-400', className)}>
        No Logo
      </div>
    );
  };

  const renderLumbiniFullBill = () => (
    <div className="relative overflow-hidden rounded-sm border border-[#ADB9CE] bg-white text-slate-900">
      {template.showWatermark && previewLogoUrl ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-20 bottom-2 flex items-center justify-center opacity-[0.08]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewLogoUrl}
            alt=""
            className="h-80 w-80 object-contain"
          />
        </div>
      ) : null}

      <div className="relative z-10">
        {/* 3-Column Header Grid */}
        <div className="grid grid-cols-[7.25rem_minmax(0,1fr)_9.5rem] border-b border-[#ADB9CE]">
          <div className="flex items-center justify-center border-r border-[#ADB9CE] p-2">
            {template.showLogo ? (
              previewLogoUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={previewLogoUrl}
                  alt={`${previewName} logo`}
                  className="h-20 w-20 object-contain"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-slate-300 text-[9px] text-slate-400">
                  No Logo
                </div>
              )
            ) : null}
          </div>

          <div className="flex flex-col items-start justify-center px-4 py-2.5 text-left">
            {template.showRegistrationNumber && registrationNumber ? (
              <p className="text-[9px] text-slate-700">
                रजि.नं. {toNepaliDigits(registrationNumber)}
              </p>
            ) : null}
            <p className="text-base font-bold leading-tight text-[#24478F]">
              {previewName}
            </p>
            {previewEnglishName ? (
              <p className="mt-0.5 text-[10px] font-medium text-slate-800">
                {previewEnglishName}
              </p>
            ) : null}
            <p className="mt-0.5 text-[9.5px] text-slate-700">{previewAddress}</p>
            {previewEmail ? (
              <p className="mt-0.5 text-[9px] text-slate-700">Email: {previewEmail}</p>
            ) : null}
          </div>

          <div className="border-l border-[#ADB9CE] px-2.5 py-2 text-[9px] leading-snug text-slate-800">
            {template.showBranchContacts && lumbiniContactLines.length > 0 ? (
              <>
                <p className="font-bold text-[#24478F]">कार्यालय सम्पर्क :</p>
                <div className="mt-0.5 space-y-0.5">
                  {lumbiniContactLines.map((line, index) => (
                    <p key={index} className="truncate">{line}</p>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>

        {/* Sub-Header Meta Strip */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-stretch border-b border-[#ADB9CE] text-[10px]">
          <div className="flex items-center px-3 py-1.5 font-semibold text-slate-800">
            र.नं. १.४२३७ (२०८३/८४)
          </div>
          <div className="flex items-center justify-center bg-[#24478F] px-6 py-1.5 text-xs font-bold text-white">
            {previewTitle}
          </div>
          <div className="flex items-center justify-start gap-1.5 px-3.5 py-1.5 text-left text-slate-800">
            <span>शाखा : मुख्य शाखा</span>
            {template.showPanNumber && panNumber ? (
              <span className="text-[9px] text-slate-600">| पान नं.: {toNepaliDigits(panNumber)}</span>
            ) : null}
          </div>
        </div>

        {/* Customer / Vehicle Details */}
        <div className="space-y-1 px-4 pt-3 pb-2 text-[10px] leading-snug text-slate-900">
          <div className="grid grid-cols-[4.5rem_1fr]">
            <span className="font-semibold">नाम:</span>
            <span>Santoshi Pandey</span>
          </div>
          <div className="grid grid-cols-[4.5rem_1fr]">
            <span className="font-semibold">ठेगाना:</span>
            <span>Lumbini Province (P5), Rupandehi</span>
          </div>
          <div className="grid grid-cols-[4.5rem_1fr]">
            <span className="font-semibold">फोन नम्बर:</span>
            <span>9842787778</span>
          </div>
          <div className="grid grid-cols-[4.5rem_1fr]">
            <span className="font-semibold">सवारी नं.:</span>
            <span>LU-2-KHA-2736 (Tipper 6 wheeler 10 Ton)</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 pl-[4.5rem] text-[10px]">
            <span>अवधि: २०८३/१०/०१ | २०८३/१०/२९</span>
            <span>मिति: २०८३/०१/१४</span>
          </div>
        </div>

        {/* 6-Column Fee Table */}
        <div className="px-4 py-1.5">
          <table className="w-full border-collapse text-[10px]">
            <thead>
              <tr className="bg-[#EDF1F8] text-slate-900">
                <th className="w-10 border border-[#ADB9CE] px-1.5 py-1 text-center font-semibold">क्र.सं.</th>
                <th className="border border-[#ADB9CE] px-2 py-1 text-left font-semibold">शुल्क विवरण</th>
                <th className="w-12 border border-[#ADB9CE] px-1.5 py-1 text-center font-semibold">अवधि</th>
                <th className="w-20 border border-[#ADB9CE] px-2 py-1 text-right font-semibold">दर</th>
                <th className="w-20 border border-[#ADB9CE] px-2 py-1 text-right font-semibold">रकम</th>
                <th className="w-20 border border-[#ADB9CE] px-2 py-1 text-left font-semibold">कैफियत</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-[#ADB9CE] px-1.5 py-1.5 text-center">१</td>
                <td className="border border-[#ADB9CE] px-2 py-1.5">मासिक दुर्घटना शुल्क</td>
                <td className="border border-[#ADB9CE] px-1.5 py-1.5 text-center">१</td>
                <td className="border border-[#ADB9CE] px-2 py-1.5 text-right">२,५००/००</td>
                <td className="border border-[#ADB9CE] px-2 py-1.5 text-right">२,५००/००</td>
                <td className="border border-[#ADB9CE] px-2 py-1.5" />
              </tr>
            </tbody>
          </table>

          <div className="mt-1.5 flex justify-end pr-20 text-[10px]">
            <div className="flex items-center gap-6">
              <span>जम्मा रकम:</span>
              <span className="font-bold">२,५००/००</span>
            </div>
          </div>
        </div>

        {/* Remarks & Amount in Words */}
        <div className="space-y-0.5 px-4 pb-3 text-[9.5px] leading-snug text-slate-900">
          <p>कैफियत: अनलाइन</p>
          <p>अक्षरेपी: दुई हजार पाँच सय रूपैयाँ मात्र।</p>
          <p>टिप्पणी: सिटिजन बैंक</p>
        </div>

        {/* Blue-Accented Notice Box */}
        {activeNoticeLines.length > 0 ? (
          <div className="grid grid-cols-[4.5rem_1fr] border-y border-[#ADB9CE]">
            <div className="bg-[#24478F] px-3 py-2 text-[10px] font-bold text-white">
              {previewNoticeTitle}
            </div>
            <ul className="space-y-0.5 bg-white px-3 py-2 text-[9px] leading-snug text-slate-900">
              {activeNoticeLines.map((line, index) => (
                <li key={index}>- {line}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Signatures */}
        <div className="flex items-end justify-between gap-4 px-5 pt-4 pb-4 text-[10px]">
          <div className="w-32">
            <p className="font-bold">जारी गर्ने</p>
            <div className="mt-6 border-t border-[#ADB9CE] pt-1 text-[9px] text-slate-800">
              Bishnu kandel
            </div>
          </div>
          {previewNoticeLines.length > 0 && template.footerNote.trim() ? (
            <p className="max-w-xs pb-1 text-center text-[8.5px] text-slate-600">
              {template.footerNote.trim()}
            </p>
          ) : null}
          <div className="w-32 text-right">
            <p className="font-bold">दस्तखत गर्ने</p>
            <div className="mt-6 border-t border-[#ADB9CE] pt-1 text-[9px] text-transparent">
              .
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderStandardFullBill = () => (
    <div
      className={cn(
        'relative rounded-lg bg-white text-slate-900 shadow-xs',
        template.layout === 'modern_bordered'
          ? 'border-2 border-slate-800 p-4'
          : 'border border-slate-300 p-4',
        template.layout === 'compact_thermal' && 'p-3',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          {template.showRegistrationNumber && registrationNumber ? (
            <p className="text-[10px] text-slate-700">द.नं. {toNepaliDigits(registrationNumber)}</p>
          ) : null}
          {renderLogoElement('h-12 w-12')}
        </div>

        <div className="min-w-0 flex-1 text-center">
          <p className={cn('font-bold leading-snug text-slate-900', template.layout === 'compact_thermal' ? 'text-sm' : 'text-base')}>
            {previewName}
          </p>
          {previewEnglishName ? (
            <p className="text-[10px] text-slate-700">{previewEnglishName}</p>
          ) : null}
          <p className="mt-0.5 text-[11px] font-medium text-slate-700">{previewAddress}</p>
          {template.regionalOfficeText.trim() ? (
            <p className="mt-0.5 text-[10px] text-slate-600">{template.regionalOfficeText.trim()}</p>
          ) : null}
          {previewEmail ? (
            <p className="mt-0.5 text-[9.5px] text-slate-600">Email: {previewEmail}</p>
          ) : null}
          {template.organizationPurpose.trim() ? (
            <p className="mt-0.5 text-[10px] text-slate-700">{template.organizationPurpose.trim()}</p>
          ) : null}
          <p className="mt-1 text-xs font-bold text-slate-900">{previewTitle}</p>
        </div>

        {template.showBranchContacts && template.contactBranches.some((entry) => entry.name.trim() || entry.phones.trim()) ? (
          <div className="max-w-32 shrink-0 text-right text-[9px] leading-tight text-slate-700">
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
          'mt-3 flex flex-wrap items-center justify-between gap-2 pt-2 pb-1.5 text-[10px] font-semibold text-slate-800',
          template.layout === 'modern_bordered'
            ? 'border-y-2 border-double border-slate-800'
            : 'border-y border-slate-700',
        )}
      >
        <span>बिल नं. १.४२३७ (मुख्य शाखा)</span>
        {template.showPanNumber && panNumber ? <span>पान नं. {toNepaliDigits(panNumber)}</span> : null}
        <span>मिति २०८३/०१/१४</span>
      </div>

      {/* Details Block */}
      <div className="mt-2.5 space-y-1 text-[10px] text-slate-800">
        <div className="flex flex-wrap justify-between gap-2">
          <span><strong>धनीको नाम:</strong> Santoshi Pandey (9842787778)</span>
          <span><strong>ठेगाना:</strong> Lumbini Province (P5), Rupandehi</span>
        </div>
        <p><strong>सवारी नं.:</strong> LU-2-KHA-2736 (Tipper 6 wheeler 10 Ton)</p>
        <p><strong>आर्थिक वर्ष:</strong> २०८३/८४ को लागि मिति २०८३/१०/०१ देखि २०८३/१०/२९ सम्म संघको नियमानुसार रकम प्राप्त भयो</p>
      </div>

      {/* 5-Column Fee Table */}
      <table className="mt-2.5 w-full border-collapse text-[10px]">
        <thead>
          <tr className="bg-slate-50 text-slate-900">
            <th className="w-10 border border-slate-700 px-1.5 py-1 text-center font-semibold">सि.नं.</th>
            <th className="border border-slate-700 px-2 py-1 text-left font-semibold">रसिद विवरण</th>
            <th className="w-20 border border-slate-700 px-2 py-1 text-right font-semibold">रकम दर</th>
            <th className="w-20 border border-slate-700 px-2 py-1 text-right font-semibold">जम्मा रकम</th>
            <th className="w-20 border border-slate-700 px-2 py-1 text-center font-semibold">कैफियत</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border-x border-slate-700 px-1.5 py-2 text-center">१</td>
            <td className="border-x border-slate-700 px-2 py-2">मासिक दुर्घटना शुल्क (१ महिना)</td>
            <td className="border-x border-slate-700 px-2 py-2 text-right">२,५००/००</td>
            <td className="border-x border-slate-700 px-2 py-2 text-right">२,५००/००</td>
            <td className="border-x border-slate-700 px-2 py-2 text-center" />
          </tr>
          <tr>
            <td className="border border-slate-700 px-1.5 py-1 text-center">रुट:</td>
            <td className="border border-slate-700 px-2 py-1" />
            <td className="border border-slate-700 px-2 py-1 text-right font-bold">जम्मा रु.</td>
            <td className="border border-slate-700 px-2 py-1 text-right font-bold">२,५००/००</td>
            <td className="border border-slate-700 px-2 py-1 text-center" />
          </tr>
        </tbody>
      </table>

      {/* Amount in Words & Remarks */}
      <div className="mt-2 border border-slate-700 text-[10px]">
        <div className="border-b border-slate-700 px-2 py-1 font-semibold">
          अक्षरेपी: दुई हजार पाँच सय रूपैयाँ मात्र ।
        </div>
        <div className="px-2 py-1">
          कैफियत: अनलाइन | सिटिजन बैंक
        </div>
      </div>

      {/* Signatures */}
      <div className="mt-6 flex items-end justify-between gap-4 text-[9.5px]">
        <div className="w-28 border-t border-slate-700 pt-1">
          <p className="font-semibold">बुझाउनेको सही</p>
          <p className="text-[8.5px] text-slate-600">२०८३/०१/१४</p>
        </div>
        <p className="text-[8.5px] text-slate-600">१२:००:००</p>
        <div className="w-28 border-t border-slate-700 pt-1 text-right">
          <p className="font-semibold">बुझिलिनेको सही</p>
          <p className="text-[8.5px] text-slate-600">Bishnu kandel</p>
        </div>
      </div>

      {template.footerNote.trim() ? (
        <p className="mt-3 border-t border-dashed border-slate-300 pt-2 text-center text-[9.5px] text-slate-600">
          {template.footerNote.trim()}
        </p>
      ) : null}
    </div>
  );

  return (
    <div
      className={cn(
        'grid gap-5',
        isWidePreview ? 'grid-cols-1' : 'xl:grid-cols-[minmax(0,1.05fr)_minmax(24rem,0.95fr)]',
      )}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-[#111215]">Template Layout Preset</Label>
          <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Receipt template layout preset">
            {RECEIPT_TEMPLATE_PRESETS.map((preset) => {
              const selected = template.layout === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => onChange((current) => ({
                    ...current,
                    layout: preset.value,
                    pageSize: getDefaultReceiptPageSize(preset.value),
                  }))}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors',
                    selected
                      ? 'border-[#EA5A29] bg-[#FFF6F0]'
                      : 'border-border/80 bg-white hover:bg-slate-50',
                    disabled && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-[#111215]">{preset.label}</span>
                      {preset.badge ? (
                        <Badge variant="outline" size="sm" className="border-sky-200 bg-sky-50 px-1.5 py-0 text-[9px] text-sky-800">
                          {preset.badge}
                        </Badge>
                      ) : null}
                    </div>
                    {selected ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#EA5A29]" aria-hidden="true" /> : null}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{preset.description}</p>
                  <PresetThumbnail preset={preset.value} />
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs font-semibold text-[#111215]">Default Page Size</Label>
          <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Default receipt page size">
            {([
              {
                value: 'A5' as ReceiptPageSize,
                label: 'A5 (210 × 148 mm)',
                description: 'Default for Narayani & standard receipts. Users can still switch to A4 when printing or downloading.',
              },
              {
                value: 'A4' as ReceiptPageSize,
                label: 'A4 (297 × 210 mm)',
                description: 'Default for Lumbini Official receipts. Users can still switch to A5 when printing or downloading.',
              },
            ]).map((option) => {
              const selected = template.pageSize === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => onChange((current) => ({ ...current, pageSize: option.value }))}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors',
                    selected
                      ? 'border-[#EA5A29] bg-[#FFF6F0]'
                      : 'border-border/80 bg-white hover:bg-slate-50',
                    disabled && 'cursor-not-allowed opacity-60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#111215]">{option.label}</span>
                    {selected ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#EA5A29]" aria-hidden="true" /> : null}
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{option.description}</p>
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
            <Label htmlFor={`${idPrefix}-name-english`} className="text-xs">
              English Organization Name (Optional)
            </Label>
            <Input
              id={`${idPrefix}-name-english`}
              value={template.organizationNameEnglish}
              disabled={disabled}
              maxLength={160}
              onChange={(event) => onChange((current) => ({ ...current, organizationNameEnglish: event.target.value }))}
              placeholder="e.g. Lumbini Truck Transport Entrepreneurs Association"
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

          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-email-override`} className="text-xs">
              Email Override (Optional)
            </Label>
            <Input
              id={`${idPrefix}-email-override`}
              value={template.emailOverride}
              disabled={disabled}
              maxLength={120}
              onChange={(event) => onChange((current) => ({ ...current, emailOverride: event.target.value }))}
              placeholder={email || 'Uses Primary Entity email'}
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
          <Label className="text-xs font-semibold text-[#111215]">Visible Header &amp; Body Fields</Label>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {([
              ['showLogo', 'Show Tenant Logo'],
              ['showPanNumber', 'Show PAN Number'],
              ['showRegistrationNumber', 'Show Registration Number'],
              ['showBranchContacts', 'Show Branch Contact Numbers'],
              ['showWatermark', 'Show Center Logo Watermark'],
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
                Only contacts configured here by SuperAdmin are shown in the receipt header top-right. Leave empty to hide contacts.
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
              No receipt contacts configured. Top-right contacts will not be shown on bills.
            </p>
          ) : (
            <div className="space-y-2">
              {template.contactBranches.map((entry, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
                  <Input
                    value={entry.name}
                    disabled={disabled}
                    placeholder="Branch (e.g. भैरहवा)"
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
                    placeholder="Phones (e.g. 071-570088, 071-570386)"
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

        <div className="space-y-2.5 rounded-lg border border-border/80 bg-slate-50/50 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Label className="text-xs font-semibold text-[#111215]">Notice Box (नोट:) Terms</Label>
              <p className="text-[11px] text-muted-foreground">
                One notice bullet per line (max 10 lines). Printed inside the blue-accented नोट box on Lumbini Official receipts.
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1.5 border-sky-200 bg-white text-sky-900 hover:bg-sky-50"
              disabled={disabled}
              onClick={handleLoadLumbiniNotices}
            >
              <Sparkles className="h-3 w-3 text-sky-700" aria-hidden="true" />
              Load Lumbini Default Notices
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-notice-title`} className="text-[11px]">Notice Heading</Label>
              <Input
                id={`${idPrefix}-notice-title`}
                value={template.noticeTitle}
                disabled={disabled}
                maxLength={40}
                onChange={(event) => onChange((current) => ({ ...current, noticeTitle: event.target.value }))}
                placeholder="नोट:"
                className="h-8 bg-white text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-notice-lines`} className="text-[11px]">Notice Lines (1 per line)</Label>
              <Textarea
                id={`${idPrefix}-notice-lines`}
                value={template.noticeLines.join('\n')}
                disabled={disabled}
                rows={4}
                onChange={(event) => {
                  const nextLines = event.target.value.split('\n').slice(0, 10);
                  onChange((current) => ({ ...current, noticeLines: nextLines }));
                }}
                placeholder="संघबाट दुर्घटना सुविधा प्राप्त गर्न दर्ता, मासिक शुल्क तथा तेश्रो पक्ष बीमा अनिवार्य गरिएको छ।"
                className="bg-white text-xs"
              />
            </div>
          </div>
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

      <aside aria-label="Full bill live preview" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold text-[#111215]">Live Full Bill Preview</p>
            <Badge variant="outline" size="sm" className="border-slate-200 bg-white text-[10px] font-medium text-slate-600">
              {template.pageSize === 'A4' ? 'ISO A4 · 297 × 210 mm' : 'ISO A5 · 210 × 148 mm'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant={previewMode === 'html' ? 'default' : 'outline'}
              className={cn(
                'gap-1 text-[11px]',
                previewMode === 'html' && 'bg-[#111215] text-white hover:bg-slate-800',
              )}
              onClick={() => setPreviewMode('html')}
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              Full Bill (Live)
            </Button>
            <Button
              type="button"
              size="xs"
              variant={previewMode === 'pdf' ? 'default' : 'outline'}
              className={cn(
                'gap-1 text-[11px]',
                previewMode === 'pdf' && 'bg-[#EA5A29] text-white hover:bg-[#CE4522]',
              )}
              disabled={isGeneratingPdf}
              onClick={() => void generatePdfPreview()}
            >
              {isGeneratingPdf ? (
                <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <FileText className="h-3 w-3" aria-hidden="true" />
              )}
              Preview Real PDF
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="gap-1 text-[11px]"
              aria-label={isWidePreview ? 'Switch to split preview' : 'Expand full bill preview'}
              onClick={() => setIsWidePreview((current) => !current)}
            >
              {isWidePreview ? (
                <>
                  <Minimize2 className="h-3 w-3" aria-hidden="true" />
                  Split View
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3" aria-hidden="true" />
                  Wide Preview
                </>
              )}
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-border/80 bg-slate-50/70 p-3 sm:p-4">
          {previewMode === 'pdf' ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>Generated directly from your unsaved draft settings using the real PDF engine.</span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="gap-1 bg-white text-[11px]"
                    disabled={isGeneratingPdf}
                    onClick={() => void generatePdfPreview()}
                  >
                    <RefreshCw className={cn('h-3 w-3', isGeneratingPdf && 'animate-spin')} aria-hidden="true" />
                    Refresh PDF
                  </Button>
                  {pdfPreviewUrl ? (
                    <Button
                      asChild
                      size="xs"
                      variant="outline"
                      className="gap-1 bg-white text-[11px]"
                    >
                      <a href={pdfPreviewUrl} download="receipt-template-preview.pdf">
                        <Download className="h-3 w-3" aria-hidden="true" />
                        Download Sample PDF
                      </a>
                    </Button>
                  ) : null}
                </div>
              </div>

              {pdfPreviewError ? (
                <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                  {pdfPreviewError}
                </p>
              ) : null}

              {isGeneratingPdf ? (
                <div className="flex h-[28rem] items-center justify-center rounded-lg border border-dashed border-border bg-white text-xs text-muted-foreground">
                  Rendering sample receipt PDF...
                </div>
              ) : pdfPreviewUrl ? (
                <iframe
                  src={pdfPreviewUrl}
                  title="Live Receipt PDF Preview"
                  className="h-[30rem] w-full rounded-lg border border-border/80 bg-white"
                />
              ) : (
                <div className="flex h-[28rem] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-white px-4 text-center text-xs text-muted-foreground">
                  <FileText className="h-6 w-6 text-slate-400" aria-hidden="true" />
                  <p>Click &ldquo;Preview Real PDF&rdquo; to inspect the exact printable PDF bytes before saving.</p>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className={cn(isWidePreview ? 'mx-auto max-w-4xl' : 'min-w-[34rem]')}>
                {template.layout === 'lumbini_official'
                  ? renderLumbiniFullBill()
                  : renderStandardFullBill()}
              </div>
            </div>
          )}

          <p className="mt-2.5 text-[11px] text-muted-foreground">
            Sample bill shown for preview before saving. Changes persist to this tenant&apos;s{' '}
            <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px]">SettingResource</code> and apply to preview, print, and PDF downloads.
          </p>
        </div>
      </aside>
    </div>
  );
}
