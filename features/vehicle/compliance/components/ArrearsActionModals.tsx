'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, Eye, FileText, MessageSquare, Send } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { useTenantContext } from '@/contexts/tenant-context';
import { buildVehicleMemberReportHref } from '@/features/billing/components/membership/MembershipHistory';
import { useTqmsVehicleDetails } from '@/features/billing/hooks/useTqmsVehicleDetails';
import type { VehicleDocumentPeriod } from '@/features/members/api/member-vehicle.api';
import {
  fetchSmsTemplatesV1,
  previewSmsV1,
  sendRawSmsV1,
  sendSmsV1,
} from '@/features/notifications/api/sms-v1.api';
import { ReceiptDetails } from '@/features/receipts/components/ReceiptDetails';
import { fetchVehicleArrearsV1 } from '@/features/settings/api/settings-evaluators.api';
import type { ArrearsListRow } from '@/features/vehicle/compliance/utils/arrears-list';
import {
  DOCUMENT_STATUS_LABELS,
  formatArrearsDateBs,
  formatArrearsReceiptNumber,
  getArrearsOwnerDisplayLines,
  getDocumentComplianceStatus,
  resolveDocumentDownloadUrl,
  tqmsDetailsToVehicleCompliance,
} from '@/features/vehicle/compliance/utils/arrears-table-helpers';
import { asRecord, parseJsonIfString } from '@/lib/api/resource-utils';
import { smsKeys } from '@/lib/query/query-keys';
import { isValidPhoneNumber } from '@/lib/validation/phone';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';

function extractArrearsSummaryFields(payload: unknown): Array<[string, string]> {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return [];
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
  const entries: Array<[string, string]> = [];

  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'boolean') {
      entries.push([key, value ? 'हो' : 'होइन']);
    } else if (typeof value === 'number') {
      entries.push([key, toNepaliDigits(String(value))]);
    } else if (typeof value === 'string') {
      entries.push([key, value]);
    } else if (Array.isArray(value)) {
      entries.push([key, `${toNepaliDigits(value.length)} वटा`]);
    }
  }
  return entries.slice(0, 10);
}

function mergeDetailDocumentPeriod(
  rowPeriod: VehicleDocumentPeriod | undefined,
  livePeriod: VehicleDocumentPeriod | null | undefined,
): VehicleDocumentPeriod {
  const company = livePeriod?.company?.trim() || rowPeriod?.company || '';
  const policyNumber = livePeriod?.policyNumber?.trim() || rowPeriod?.policyNumber || '';
  const policyType = livePeriod?.policyType?.trim() || rowPeriod?.policyType || '';
  const route = livePeriod?.route?.trim() || rowPeriod?.route || '';
  const documentId = livePeriod?.documentId?.trim() || rowPeriod?.documentId || '';
  const downloadUrl = resolveDocumentDownloadUrl(
    livePeriod?.downloadUrl?.trim() || rowPeriod?.downloadUrl,
  ) ?? '';

  return {
    startBs: livePeriod?.startBs?.trim() || rowPeriod?.startBs || '',
    startAd: livePeriod?.startAd?.trim() || rowPeriod?.startAd || '',
    expiryBs: livePeriod?.expiryBs?.trim() || rowPeriod?.expiryBs || '',
    expiryAd: livePeriod?.expiryAd?.trim() || rowPeriod?.expiryAd || '',
    ...(company ? { company } : {}),
    ...(policyNumber ? { policyNumber } : {}),
    ...(policyType ? { policyType } : {}),
    ...(route ? { route } : {}),
    ...(documentId ? { documentId } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
  };
}

export function ArrearsDetailDialog({
  row,
  open,
  onOpenChange,
}: {
  row: ArrearsListRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const evaluationQuery = useQuery({
    queryKey: ['settings', 'vehicle-arrears', row?.vehicleNumber ?? ''],
    queryFn: ({ signal }) => fetchVehicleArrearsV1(row?.vehicleNumber ?? '', signal),
    enabled: Boolean(open && row?.vehicleNumber.trim()),
    retry: false,
  });
  const tqmsQuery = useTqmsVehicleDetails(open ? (row?.vehicleNumber ?? '') : '');

  if (!row) return null;

  const ownerLines = getArrearsOwnerDisplayLines(row.ownerName, row.operatorName);
  const evaluationFields = extractArrearsSummaryFields(evaluationQuery.data);
  const compliance = row.vehicle?.compliance;
  const liveCompliance = tqmsQuery.details
    ? tqmsDetailsToVehicleCompliance(tqmsQuery.details)
    : null;

  const insurancePeriod = mergeDetailDocumentPeriod(compliance?.insurance, liveCompliance?.insurance);
  const bluebookPeriod = mergeDetailDocumentPeriod(compliance?.bluebook, liveCompliance?.bluebook);
  const checkPassPeriod = mergeDetailDocumentPeriod(compliance?.checkPass, liveCompliance?.checkPass);
  const routePermitPeriod = mergeDetailDocumentPeriod(compliance?.routePermit, liveCompliance?.routePermit);
  const isComplianceLoading = tqmsQuery.isLoading && !liveCompliance && !compliance;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Eye className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <DialogTitle>सवारी तथा बक्यौता विवरण</DialogTitle>
              <DialogDescription>{row.vehicleNumber || '—'}</DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-border p-3.5 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] text-muted-foreground">सवारी नम्बर</dt>
              <dd className="mt-0.5 font-semibold">{row.vehicleNumber || '—'}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">सवारी प्रकार</dt>
              <dd className="mt-0.5 font-medium">{row.vehicleType || '—'}</dd>
            </div>
            {ownerLines.map((line) => (
              <div key={`${line.label}-${line.name}`}>
                <dt className="text-[11px] text-muted-foreground">
                  {line.label.replace(/:$/u, '') || 'धनीको नाम'}
                </dt>
                <dd className="mt-0.5 font-medium">{line.name}</dd>
              </div>
            ))}
            <div>
              <dt className="text-[11px] text-muted-foreground">फोन नम्बर</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{row.phone || '—'}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">शाखा</dt>
              <dd className="mt-0.5 font-medium">{row.branch || row.vehicle?.branch || '—'}</dd>
            </div>
            {row.address ? (
              <div className="sm:col-span-2">
                <dt className="text-[11px] text-muted-foreground">ठेगाना</dt>
                <dd className="mt-0.5 font-medium">{row.address}</dd>
              </div>
            ) : null}
          </dl>

          <dl className="grid gap-x-6 gap-y-3 rounded-lg border border-border bg-muted/20 p-3.5 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] text-muted-foreground">अन्तिम बिल नं.</dt>
              <dd className="mt-0.5 font-semibold tabular-nums">
                {formatArrearsReceiptNumber(row.receiptNumber)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">अन्तिम बिल मिति</dt>
              <dd className="mt-0.5 font-medium tabular-nums">
                {formatArrearsDateBs(row.billingDate)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">सम्म मिति</dt>
              <dd className="mt-0.5 font-medium tabular-nums">
                {formatArrearsDateBs(row.expiryDate)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">रकम / आर्थिक वर्ष</dt>
              <dd className="mt-0.5 font-medium tabular-nums">
                {row.totalAmount !== undefined
                  ? `रु. ${toNepaliDigits(formatCurrency(row.totalAmount))}`
                  : '—'}
                {row.fiscalYear ? ` (${toNepaliDigits(row.fiscalYear)})` : ''}
              </dd>
            </div>
          </dl>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground">कागजात म्याद विवरण</p>
            {isComplianceLoading ? (
              <div className="grid gap-3 rounded-lg border border-border p-3 text-xs sm:grid-cols-2" aria-busy="true">
                {['बीमा म्याद', 'ब्लुबुक म्याद', 'जाँचपास म्याद', 'रुट परमिट म्याद'].map((label) => (
                  <div key={label} className="space-y-1.5">
                    <p className="text-muted-foreground">{label}</p>
                    <span className="inline-block h-4 w-28 animate-pulse rounded bg-muted" aria-hidden="true" />
                  </div>
                ))}
              </div>
            ) : (
              <dl className="grid gap-3 rounded-lg border border-border p-3 text-xs sm:grid-cols-2">
                <div className="space-y-0.5">
                  <dt className="text-muted-foreground">
                    बीमा म्याद ({DOCUMENT_STATUS_LABELS[getDocumentComplianceStatus(insurancePeriod)]})
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatArrearsDateBs(insurancePeriod.expiryBs || insurancePeriod.expiryAd)}
                  </dd>
                  {insurancePeriod.company ? (
                    <p className="text-[11px] text-muted-foreground">{insurancePeriod.company}</p>
                  ) : null}
                  {insurancePeriod.downloadUrl ? (
                    <a
                      href={insurancePeriod.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      कागजात हेर्नुहोस्
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
                <div className="space-y-0.5">
                  <dt className="text-muted-foreground">
                    ब्लुबुक म्याद ({DOCUMENT_STATUS_LABELS[getDocumentComplianceStatus(bluebookPeriod)]})
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatArrearsDateBs(bluebookPeriod.expiryBs || bluebookPeriod.expiryAd)}
                  </dd>
                  {bluebookPeriod.startBs || bluebookPeriod.startAd ? (
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      जारी: {formatArrearsDateBs(bluebookPeriod.startBs || bluebookPeriod.startAd)}
                    </p>
                  ) : null}
                  {bluebookPeriod.downloadUrl ? (
                    <a
                      href={bluebookPeriod.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      कागजात हेर्नुहोस्
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
                <div className="space-y-0.5">
                  <dt className="text-muted-foreground">
                    जाँचपास म्याद ({DOCUMENT_STATUS_LABELS[getDocumentComplianceStatus(checkPassPeriod)]})
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatArrearsDateBs(checkPassPeriod.expiryBs || checkPassPeriod.expiryAd)}
                  </dd>
                  {checkPassPeriod.startBs || checkPassPeriod.startAd ? (
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      जारी: {formatArrearsDateBs(checkPassPeriod.startBs || checkPassPeriod.startAd)}
                    </p>
                  ) : null}
                  {checkPassPeriod.downloadUrl ? (
                    <a
                      href={checkPassPeriod.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      कागजात हेर्नुहोस्
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
                <div className="space-y-0.5">
                  <dt className="text-muted-foreground">
                    रुट परमिट म्याद ({DOCUMENT_STATUS_LABELS[getDocumentComplianceStatus(routePermitPeriod)]})
                  </dt>
                  <dd className="font-medium tabular-nums">
                    {formatArrearsDateBs(routePermitPeriod.expiryBs || routePermitPeriod.expiryAd)}
                  </dd>
                  {routePermitPeriod.route ? (
                    <p className="text-[11px] text-muted-foreground">रुट: {routePermitPeriod.route}</p>
                  ) : null}
                  {routePermitPeriod.downloadUrl ? (
                    <a
                      href={routePermitPeriod.downloadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      कागजात हेर्नुहोस्
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </dl>
            )}
          </div>

          {evaluationFields.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">प्रणाली बक्यौता मूल्याङ्कन</p>
              <dl className="grid gap-2 rounded-lg border border-border p-3 text-xs sm:grid-cols-2">
                {evaluationFields.map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between gap-2 border-b border-border/50 pb-1">
                    <dt className="text-muted-foreground">{key}</dt>
                    <dd className="font-medium tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button asChild type="button" variant="outline" size="sm">
            <Link href={buildVehicleMemberReportHref(row.vehicleNumber, row.vehicleId)}>
              कारोबार रिपोर्ट हेर्नुहोस्
              <ExternalLink className="ml-1.5 h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild type="button" size="sm">
            <Link href="/dashboard/billing-new">बिलिङमा जानुहोस्</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ArrearsReceiptDialog({
  row,
  open,
  onOpenChange,
}: {
  row: ArrearsListRow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!row) return null;

  if (row.receipt) {
    return <ReceiptDetails receipt={row.receipt} open={open} onOpenChange={onOpenChange} />;
  }

  const ownerLines = getArrearsOwnerDisplayLines(row.ownerName, row.operatorName);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <FileText className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <DialogTitle>अन्तिम बिल विवरण</DialogTitle>
              <DialogDescription>
                {row.vehicleNumber} · बिल नं. {formatArrearsReceiptNumber(row.receiptNumber)}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <dl className="grid gap-3 rounded-lg border border-border p-3.5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-[11px] text-muted-foreground">अन्तिम बिल नं.</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">
              {formatArrearsReceiptNumber(row.receiptNumber)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">अन्तिम बिल मिति</dt>
            <dd className="mt-0.5 font-medium tabular-nums">
              {formatArrearsDateBs(row.billingDate)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">सम्म मिति</dt>
            <dd className="mt-0.5 font-medium tabular-nums">
              {formatArrearsDateBs(row.expiryDate)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">कुल रकम</dt>
            <dd className="mt-0.5 font-medium tabular-nums">
              {row.totalAmount !== undefined
                ? `रु. ${toNepaliDigits(formatCurrency(row.totalAmount))}`
                : '—'}
            </dd>
          </div>
          {ownerLines.map((line) => (
            <div key={`${line.label}-${line.name}`}>
              <dt className="text-[11px] text-muted-foreground">
                {line.label.replace(/:$/u, '') || 'धनीको नाम'}
              </dt>
              <dd className="mt-0.5 font-medium">{line.name}</dd>
            </div>
          ))}
          <div>
            <dt className="text-[11px] text-muted-foreground">शाखा</dt>
            <dd className="mt-0.5 font-medium">{row.branch || '—'}</dd>
          </div>
        </dl>

        <DialogFooter className="gap-2">
          <Button asChild type="button" variant="outline" size="sm">
            <Link href="/dashboard/receipts">रसिद सूची खोल्नुहोस्</Link>
          </Button>
          <Button asChild type="button" size="sm">
            <Link href="/dashboard/billing-new">नयाँ बिल बनाउनुहोस्</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ArrearsSmsDialog({
  rows,
  open,
  onOpenChange,
}: {
  rows: ArrearsListRow[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { toast } = useToast();
  const { sanghBranch } = useTenantContext();
  const templatesQuery = useQuery({
    queryKey: smsKeys.templates(),
    queryFn: ({ signal }) => fetchSmsTemplatesV1(signal),
    enabled: open,
    retry: false,
  });

  const recipients = rows.filter((row) => isValidPhoneNumber(row.phone));
  const primaryRow = recipients[0] ?? rows[0] ?? null;
  const defaultMessage = rows.length === 1 && primaryRow
    ? `नमस्कार, सवारी नम्बर ${primaryRow.vehicleNumber} को सदस्यता/शुल्क म्याद ${formatArrearsDateBs(primaryRow.expiryDate)} रहेको छ। कृपया समयमै नवीकरण गर्नुहोस्।`
    : '';

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('CUSTOM');
  const [messageDraft, setMessageDraft] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const message = messageDraft ?? defaultMessage;
  const templates = templatesQuery.data ?? [];

  const handleOpenChange = (nextOpen: boolean) => {
    if (isSending) return;
    if (!nextOpen) {
      setSelectedTemplateId('CUSTOM');
      setMessageDraft(null);
    }
    onOpenChange(nextOpen);
  };

  const handleTemplateChange = async (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (templateId === 'CUSTOM') {
      setMessageDraft(defaultMessage);
      return;
    }
    const selected = templates.find((template) => template.id === templateId);
    if (!selected) return;

    if (primaryRow && isValidPhoneNumber(primaryRow.phone)) {
      setIsPreviewing(true);
      try {
        const preview = await previewSmsV1({
          receiver: primaryRow.phone.trim(),
          templateId,
          smsType: selected.smsType,
          vehicleNumber: primaryRow.vehicleNumber,
          expiryBs: formatArrearsDateBs(primaryRow.expiryDate),
          ...(sanghBranch ? { sanghBranch } : {}),
        });
        setMessageDraft(preview.message || selected.content);
        return;
      } catch {
        // Fallback to raw template content if preview service rejects optional placeholders.
      } finally {
        setIsPreviewing(false);
      }
    }
    setMessageDraft(selected.content);
  };

  const handleSend = async () => {
    if (recipients.length === 0 || !message.trim() || isSending) return;
    setIsSending(true);
    let sentCount = 0;
    let lastError: string | null = null;

    for (const target of recipients) {
      try {
        if (selectedTemplateId !== 'CUSTOM') {
          await sendSmsV1({
            receiver: target.phone.trim(),
            templateId: selectedTemplateId,
            vehicleNumber: target.vehicleNumber,
            expiryBs: formatArrearsDateBs(target.expiryDate),
            ...(sanghBranch ? { sanghBranch } : {}),
          });
        } else {
          await sendRawSmsV1({
            receiver: target.phone.trim(),
            message: message.trim(),
          });
        }
        sentCount += 1;
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'SMS पठाउन सकिएन।';
      }
    }

    setIsSending(false);
    if (sentCount > 0) {
      toast({
        title: 'SMS पठाइयो',
        description: `${toNepaliDigits(sentCount)}/${toNepaliDigits(recipients.length)} सवारीमा SMS पठाइयो।`,
      });
      handleOpenChange(false);
    } else {
      toast({
        title: 'SMS पठाउन असफल',
        description: lastError ?? 'मान्य फोन नम्बर फेला परेन।',
        variant: 'destructive',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!isSending}>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <DialogTitle>SMS रिमाइन्डर पठाउनुहोस्</DialogTitle>
              <DialogDescription>
                चयन गरिएका सवारी: {toNepaliDigits(rows.length)} (फोन नम्बर भएका: {toNepaliDigits(recipients.length)})
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3">
          {recipients.length === 0 ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              छानिएका सवारीमा मान्य फोन नम्बर उपलब्ध छैन।
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {recipients.slice(0, 6).map((item) => (
                <Badge key={item.key} variant="secondary" className="text-[11px] font-normal">
                  {item.vehicleNumber} ({item.phone})
                </Badge>
              ))}
              {recipients.length > 6 ? (
                <Badge variant="outline" className="text-[11px]">
                  +{toNepaliDigits(recipients.length - 6)} अन्य
                </Badge>
              ) : null}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="arrears-sms-template" className="text-xs">SMS टेम्प्लेट</Label>
            <Select
              value={selectedTemplateId}
              onValueChange={(value) => void handleTemplateChange(value)}
              disabled={isSending || isPreviewing}
            >
              <SelectTrigger id="arrears-sms-template" className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CUSTOM">आफैं सन्देश लेख्नुहोस् (Custom)</SelectItem>
                {templates.map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="arrears-sms-message" className="text-xs">सन्देश</Label>
            <Textarea
              id="arrears-sms-message"
              rows={4}
              value={message}
              onChange={(event) => setMessageDraft(event.target.value)}
              placeholder="सन्देश लेख्नुहोस्..."
              disabled={isSending || isPreviewing}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={isSending}
          >
            रद्द गर्नुहोस्
          </Button>
          <Button
            type="button"
            disabled={recipients.length === 0 || !message.trim() || isSending}
            onClick={() => void handleSend()}
            className="gap-1.5"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            {isSending ? 'पठाइँदैछ...' : 'SMS पठाउनुहोस्'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
