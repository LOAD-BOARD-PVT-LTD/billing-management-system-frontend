'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Download, ExternalLink, Eye, LoaderCircle, Plus, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import {
  getDefaultReceiptPageSize,
  type ReceiptPageSize,
} from '@/features/settings/api/grouped-settings.api';
import type { OrganizationBranch } from '@/constants/organization';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import type { SavedBill } from '@/features/billing/model/bill.types';
import { usePermissions } from '@/features/permissions';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { resolveReceiptActionPermissions } from '@/features/receipts/utils/receipt-permissions';
import { useReceiptCancelWindow } from '@/features/settings/hooks/useReceiptCancelWindow';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import { extractResolvedLogoUrl, resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import {
  createBillPreviewPdf,
  downloadBillPdf,
  resolveArchivedReceiptPdfUrl,
} from '@/features/receipts/services/receipt-document.service';
import { cancelReceipt, recordReceiptPrint } from '@/features/receipts/api/bill-resource.api';
import { memberKeys } from '@/lib/query/member-keys';
import { dashboardKeys, receiptsKeys, reportsKeys } from '@/lib/query/query-keys';

type PdfState =
  | { status: 'generating' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

export function PrintableBillReceipt({
  bill,
  onBack,
  onVoided,
  backLabel = 'नयाँ बिल',
  backAction = 'new-bill',
  copies = 1,
  voided = false,
  branding,
  branches,
  resourceContent,
  externalContent = null,
}: {
  bill: SavedBill;
  onBack: () => void;
  onVoided?: (billId: string) => void;
  backLabel?: string;
  backAction?: 'new-bill' | 'return';
  copies?: number;
  voided?: boolean;
  branding?: Partial<CompanyBrandingOptions>;
  branches?: readonly OrganizationBranch[];
  resourceContent?: Record<string, unknown>;
  externalContent?: unknown;
}) {
  const [pdfState, setPdfState] = useState<PdfState>({ status: 'generating' });
  const [generationAttempt, setGenerationAttempt] = useState(0);
  const [isRecordingPrint, setIsRecordingPrint] = useState(false);
  const [voidedBillId, setVoidedBillId] = useState<string | null>(null);
  const isVoided = voided || voidedBillId === bill.id;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [printResourceContent, setPrintResourceContent] = useState<unknown>(resourceContent ?? bill.content);
  const printFrame = useRef<HTMLIFrameElement>(null);
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { bootstrap } = useBootstrapContext();
  const { permissions } = usePermissions();
  const { records: tenantBranches } = useBranches({ requireCompleteDetails: false });
  const { policy: cancelWindow, error: cancelWindowError } = useReceiptCancelWindow();
  const { organization } = useOrganization();
  const { records: billingEntities } = useBillingEntities();
  const { toast } = useToast();
  const copyCount = Math.max(1, Math.min(5, Math.floor(copies)));
  const settingsLogoUrl = extractResolvedLogoUrl(bootstrap?.settingsResolved);
  const resolvedBranding = useMemo(
    () => branding ?? resolveBillBranding(
      bill,
      billingEntities,
      organization,
      organization.receiptTemplate,
      settingsLogoUrl,
    ),
    [bill, billingEntities, branding, organization, settingsLogoUrl],
  );
  const defaultPageSize: ReceiptPageSize = (
    resolvedBranding.pageSize
    ?? getDefaultReceiptPageSize(resolvedBranding.layout ?? 'classic_standard')
  );
  const [pageSizeOverride, setPageSizeOverride] = useState<ReceiptPageSize | null>(null);
  const selectedPageSize: ReceiptPageSize = pageSizeOverride ?? defaultPageSize;
  const effectiveBranding = useMemo(
    () => ({ ...resolvedBranding, pageSize: selectedPageSize }),
    [resolvedBranding, selectedPageSize],
  );
  const resolvedBranches = branches ?? organization.branches;

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const receiptProxy = useMemo<ReceiptRecord>(() => {
    const billingType = bill.content.billingType ?? (bill.content.customer ? 'GENERAL' : 'MEMBERSHIP');
    const isGeneral = billingType === 'GENERAL';
    const contentRecord = (
      printResourceContent && typeof printResourceContent === 'object' && !Array.isArray(printResourceContent)
        ? printResourceContent as Record<string, unknown>
        : bill.content as unknown as Record<string, unknown>
    );
    return {
      id: bill.id,
      billingType,
      customerPhone: bill.content.customer?.phone || bill.content.vehicle.smsPhone || bill.content.vehicle.phone || '',
      customerPanNumber: bill.content.customer?.panNumber ?? '',
      receiptNumber: bill.receiptNumber,
      memberNumber: isGeneral ? '' : bill.content.vehicle.id,
      fiscalYear: bill.content.fiscalYearName || bill.content.fiscalYear,
      vehicleNumber: bill.content.vehicle.vehicleNumber,
      finalDigits: bill.content.vehicle.vehicleNumber.match(/[0-9०-९]+$/u)?.[0] ?? '',
      customerName: bill.content.customer?.name || bill.content.vehicle.ownerName || '—',
      organizationName: bill.content.items.find((item) => item.billingEntity)?.billingEntity ?? '',
      billingDate: bill.content.billingDate,
      paymentDate: bill.content.billingDate,
      validUntil: bill.content.periodEnd,
      paymentMethod: bill.content.paymentMethod,
      status: isVoided ? 'CANCELLED' : 'PAID',
      totalAmount: bill.content.total,
      branchName: bill.content.branch.name,
      userName: bill.content.createdBy?.name || bill.content.createdBy?.username || '—',
      bill,
      resourceContent: contentRecord,
      externalContent,
      printedCopyCount: 0,
    };
  }, [bill, externalContent, isVoided, printResourceContent]);

  const actionAccess = useMemo(
    () => resolveReceiptActionPermissions({
      receipt: receiptProxy,
      permissions,
      user,
      branches: tenantBranches,
    }),
    [permissions, receiptProxy, tenantBranches, user],
  );

  const canCancelWithinWindow = useMemo(() => {
    if (isVoided || !cancelWindow) return false;
    if (!cancelWindow.enabled) return true;
    const paidAt = Date.parse(bill.createdAt);
    const elapsed = nowMs - paidAt;
    return Number.isFinite(paidAt) && elapsed >= 0 && elapsed <= cancelWindow.hours * 60 * 60 * 1000;
  }, [bill.createdAt, cancelWindow, isVoided, nowMs]);

  const cancelUnavailableReason = useMemo(() => {
    if (isVoided) return 'यो रसिद पहिले नै रद्द गरिएको छ';
    if (cancelWindowError) return 'रद्द समय सीमा सेटिङ लोड नभएकाले रद्द गर्न मिल्दैन';
    if (!cancelWindow) return 'रद्द समय सीमा सेटिङ लोड हुँदैछ';
    if (!cancelWindow.enabled) return undefined;
    if (!Number.isFinite(Date.parse(bill.createdAt))) return 'रसिदको भुक्तानी समय उपलब्ध छैन';
    return 'रद्द गर्ने समय सीमा सकिएको छ';
  }, [bill.createdAt, cancelWindow, cancelWindowError, isVoided]);

  const generatePdf = useCallback(async () => {
    try {
      const { url } = await createBillPreviewPdf(bill, {
        copies: copyCount,
        voided: isVoided,
        branding: effectiveBranding,
        branches: resolvedBranches,
      });
      setPdfState({ status: 'ready', url });
    } catch (error) {
      setPdfState({
        status: 'error',
        message: error instanceof Error ? error.message : 'रसिदको PDF बनाउन सकिएन।',
      });
    }
  }, [bill, copyCount, effectiveBranding, isVoided, resolvedBranches]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void generatePdf(), 0);
    return () => window.clearTimeout(timeout);
  }, [generatePdf, generationAttempt]);

  useEffect(() => () => {
    if (pdfState.status === 'ready') URL.revokeObjectURL(pdfState.url);
  }, [pdfState]);

  const openPreview = () => {
    if (pdfState.status === 'ready') window.open(pdfState.url, '_blank', 'noopener,noreferrer');
  };

  const downloadPdf = async () => {
    try {
      await downloadBillPdf(bill, {
        voided: isVoided,
        branding: effectiveBranding,
        branches: resolvedBranches,
      });
    } catch (error) {
      toast({
        title: 'रसिद डाउनलोड गर्न सकिएन',
        description: error instanceof Error ? error.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const recordPrint = async () => {
    setIsRecordingPrint(true);
    try {
      const updatedContent = await recordReceiptPrint(bill.id, printResourceContent, externalContent, copyCount);
      setPrintResourceContent(updatedContent);
      await queryClient.invalidateQueries({ queryKey: receiptsKeys.lists() });
      toast({
        title: 'प्रतिलिपि प्रिन्ट अभिलेख सुरक्षित भयो',
        description: `${copyCount} प्रति अभिलेखमा थपियो।`,
      });
    } catch (error) {
      toast({
        title: 'प्रिन्ट अभिलेख सुरक्षित भएन',
        description: error instanceof Error ? error.message : 'प्रिन्ट अभिलेख राख्न सकिएन।',
        variant: 'destructive',
      });
    } finally {
      setIsRecordingPrint(false);
    }
  };

  const printPdf = () => {
    const printWindow = printFrame.current?.contentWindow;
    if (!printWindow || pdfState.status !== 'ready') {
      toast({
        title: 'रसिद प्रिन्ट गर्न सकिएन',
        description: 'रसिद PDF तयार भएपछि पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
      return;
    }
    printWindow.focus();
    printWindow.print();
    void recordPrint();
  };

  const submitCancellation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = cancelReason.trim();
    if (!trimmed) {
      setCancelError('रसिद रद्द गर्ने कारण लेख्नुहोस्।');
      return;
    }
    setCancelError('');
    setIsCancelling(true);
    try {
      await cancelReceipt(receiptProxy, trimmed);
      setVoidedBillId(bill.id);
      setCancelOpen(false);
      setCancelReason('');
      setPdfState({ status: 'generating' });
      setGenerationAttempt((attempt) => attempt + 1);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: receiptsKeys.all }),
        queryClient.invalidateQueries({ queryKey: ['bills', 'list'] }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: memberKeys.all }),
        queryClient.invalidateQueries({ queryKey: reportsKeys.all }),
      ]);
      toast({
        title: 'रसिद रद्द भयो',
        description: `${bill.receiptNumber} रद्द गरिएको छ।`,
      });
      onVoided?.(bill.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'रसिद रद्द गर्न सकिएन।';
      setCancelError(message);
      toast({
        title: 'रसिद रद्द गर्न सकिएन',
        description: message,
        variant: 'destructive',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <section className="receipt-shell mx-auto max-w-5xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="button" variant="outline" onClick={onBack}>
          {backAction === 'return' ? (
            <ArrowLeft aria-hidden="true" className="mr-2 size-4" />
          ) : (
            <Plus aria-hidden="true" className="mr-2 size-4" />
          )}
          {backLabel}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex h-9 items-center gap-2 rounded-md border border-input bg-background px-2">
            <label htmlFor={`printable-page-size-${bill.id}`} className="text-[11px] text-muted-foreground">कागज</label>
            <Select
              value={selectedPageSize}
              onValueChange={(value) => {
                const next = value === 'A4' ? 'A4' : 'A5';
                setPageSizeOverride(next);
                setPdfState({ status: 'generating' });
              }}
            >
              <SelectTrigger id={`printable-page-size-${bill.id}`} className="h-7 w-16 border-0 px-1 text-xs shadow-none">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="A5">A5</SelectItem>
                <SelectItem value="A4">A4</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="button" variant="outline" onClick={openPreview} disabled={pdfState.status !== 'ready'}>
            <Eye aria-hidden="true" className="mr-2 size-4" />Preview receipt
          </Button>
          <Button type="button" variant="outline" onClick={printPdf} disabled={pdfState.status !== 'ready' || isRecordingPrint || isCancelling}>
            <Printer aria-hidden="true" className="mr-2 size-4" />Print {copyCount > 1 ? `(${copyCount})` : ''}
          </Button>
          {actionAccess.canVoid && !isVoided ? (
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setCancelReason('');
                setCancelError('');
                setCancelOpen(true);
              }}
              disabled={!canCancelWithinWindow || isRecordingPrint || isCancelling}
              title={cancelUnavailableReason ?? 'रसिद रद्द'}
            >
              <Ban aria-hidden="true" className="mr-2 size-4" />रद्द
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={downloadPdf} disabled={pdfState.status !== 'ready' || isRecordingPrint || isCancelling}>
            <Download aria-hidden="true" className="mr-2 size-4" />Download PDF
          </Button>
        </div>
      </div>

      <section className="rounded-lg border border-border bg-card p-4 shadow-sm">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">रसिद पूर्वावलोकन</h1>
          {bill.content.receiptPdf && !isVoided ? (
            <a
              href={resolveArchivedReceiptPdfUrl(bill)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <ExternalLink aria-hidden="true" className="size-3.5" />
              सर्भरमा सुरक्षित PDF
            </a>
          ) : null}
        </div>
        {pdfState.status === 'generating' ? (
          <div role="status" className="grid h-[70vh] place-items-center rounded-md bg-neutral-800 text-white">
            <span className="flex items-center gap-2"><LoaderCircle aria-hidden="true" className="size-5 animate-spin" />PDF तयार हुँदैछ...</span>
          </div>
        ) : pdfState.status === 'error' ? (
          <div role="alert" className="grid min-h-48 place-items-center rounded-md border border-destructive/30 bg-destructive/5 p-6 text-center">
            <div>
              <p className="text-sm text-destructive">{pdfState.message}</p>
              <Button type="button" variant="outline" className="mt-3" onClick={() => {
                setPdfState({ status: 'generating' });
                setGenerationAttempt((attempt) => attempt + 1);
              }}>
                <RefreshCw aria-hidden="true" className="mr-2 size-4" />पुनः प्रयास
              </Button>
            </div>
          </div>
        ) : (
          <iframe
            ref={printFrame}
            title={`रसिद PDF ${bill.receiptNumber}`}
            src={pdfState.url}
            className="h-[75vh] w-full rounded-md border-0 bg-neutral-800"
          />
        )}
      </section>

      {actionAccess.canVoid ? (
        <Dialog open={cancelOpen} onOpenChange={(open) => { if (!isCancelling) setCancelOpen(open); }}>
          <DialogContent className="max-w-2xl">
            <form onSubmit={(event) => void submitCancellation(event)} className="space-y-4">
              <DialogHeader>
                <DialogTitle>रसिद रद्द गर्नुहोस्</DialogTitle>
                <DialogDescription>यो काम फिर्ता गर्न मिल्दैन। रद्द गरिएको रसिद नम्बर पुनः प्रयोग हुँदैन।</DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <label htmlFor={`printable-cancel-reason-${bill.id}`} className="text-sm font-medium">रद्द गर्ने कारण</label>
                <Input
                  id={`printable-cancel-reason-${bill.id}`}
                  autoFocus
                  required
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder="उदाहरण: गलत रसिद/गलत रकम"
                  maxLength={500}
                />
              </div>
              {cancelError ? <p role="alert" className="text-sm text-destructive">{cancelError}</p> : null}
              <DialogFooter>
                <Button type="button" variant="outline" disabled={isCancelling} onClick={() => setCancelOpen(false)}>रद्द गर्नुहोस्</Button>
                <Button type="submit" variant="destructive" loading={isCancelling} disabled={!cancelReason.trim()}>रसिद रद्द गर्नुहोस्</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

    </section>
  );
}
