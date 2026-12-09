'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download, ExternalLink, Eye, LoaderCircle, Plus, Printer, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import type { OrganizationBranch } from '@/constants/organization';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import { createReceiptPdfBlob } from '@/features/receipts/services/receipt-document.service';
import { recordReceiptPrint } from '@/features/receipts/api/bill-resource.api';
import { receiptsKeys } from '@/lib/query/query-keys';
import { downloadDocument } from '@/shared/document-generation';
import { resolvePublicFileUrl } from '@/shared/files';

type PdfState =
  | { status: 'generating' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

export function PrintableBillReceipt({
  bill,
  onBack,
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
  const [printResourceContent, setPrintResourceContent] = useState<unknown>(resourceContent ?? bill.content);
  const printFrame = useRef<HTMLIFrameElement>(null);
  const queryClient = useQueryClient();
  const { organization } = useOrganization();
  const { records: billingEntities } = useBillingEntities();
  const { toast } = useToast();
  const copyCount = Math.max(1, Math.min(5, Math.floor(copies)));
  const resolvedBranding = useMemo(
    () => branding ?? resolveBillBranding(bill, billingEntities, organization),
    [bill, billingEntities, branding, organization],
  );
  const resolvedBranches = branches ?? organization.branches;

  const generatePdf = useCallback(async () => {
    try {
      const blob = await createReceiptPdfBlob(bill, copyCount, {
        voided,
        branding: resolvedBranding,
        branches: resolvedBranches,
      });
      if (blob.type !== 'application/pdf' || blob.size === 0) throw new Error('रसिद PDF तयार भएन।');
      const url = URL.createObjectURL(blob);
      setPdfState({ status: 'ready', url });
    } catch (error) {
      setPdfState({
        status: 'error',
        message: error instanceof Error ? error.message : 'रसिदको PDF बनाउन सकिएन।',
      });
    }
  }, [bill, copyCount, voided, resolvedBranding, resolvedBranches]);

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
      if (!voided && bill.content.receiptPdf) {
        const publicUrl = resolvePublicFileUrl(bill.content.receiptPdf);
        if (publicUrl) {
          try {
            const response = await fetch(publicUrl, { cache: 'no-store' });
            if (response.ok) {
              const storedBlob = await response.blob();
              if (storedBlob.size > 0 && (!storedBlob.type || storedBlob.type === 'application/pdf')) {
                const url = URL.createObjectURL(storedBlob);
                downloadDocument(url, `receipt-${bill.receiptNumber}`);
                window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
                return;
              }
            }
          } catch {
            // Fall back to regenerating the PDF client-side if the public file is unavailable.
          }
        }
      }

      const blob = await createReceiptPdfBlob(bill, 1, {
        voided,
        branding: resolvedBranding,
        branches: resolvedBranches,
        showCopyLabel: false,
      });
      if (blob.type !== 'application/pdf' || blob.size === 0) throw new Error('रसिद PDF तयार भएन।');
      const url = URL.createObjectURL(blob);
      downloadDocument(url, `receipt-${bill.receiptNumber}`);
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={openPreview} disabled={pdfState.status !== 'ready'}>
            <Eye aria-hidden="true" className="mr-2 size-4" />Preview receipt
          </Button>
          <Button type="button" variant="outline" onClick={printPdf} disabled={pdfState.status !== 'ready' || isRecordingPrint}>
            <Printer aria-hidden="true" className="mr-2 size-4" />Print {copyCount > 1 ? `(${copyCount})` : ''}
          </Button>
          <Button type="button" variant="outline" onClick={downloadPdf} disabled={pdfState.status !== 'ready' || isRecordingPrint}>
            <Download aria-hidden="true" className="mr-2 size-4" />Download PDF
          </Button>
        </div>
      </div>

      <section className="rounded-lg border border-border bg-card p-4 shadow-sm">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">रसिद पूर्वावलोकन</h1>
          {bill.content.receiptPdf ? (
            <a
              href={resolvePublicFileUrl(bill.content.receiptPdf)}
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

    </section>
  );
}
