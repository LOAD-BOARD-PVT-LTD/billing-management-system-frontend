'use client';

import type { OrganizationBranch } from '@/constants/organization';
import { attachReceiptPdfToBill } from '@/features/billing/api/bill-resource.api';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import {
  resolvePublicFileUrl,
  toStoredFileReference,
  uploadFile,
  type StoredFileReference,
} from '@/shared/files';

export type BillPdfMode = 'archive' | 'preview' | 'print' | 'download';

export interface BillPdfOptions {
  mode: BillPdfMode;
  copies?: number;
  voided?: boolean;
  branding?: Partial<CompanyBrandingOptions>;
  branches?: readonly OrganizationBranch[];
  showCopyLabel?: boolean;
  copyNumberStart?: number;
  createPdfBlob?: typeof createReceiptPdfBlob;
  fetcher?: typeof fetch;
}

export interface BillPdfOutput {
  blob: Blob;
  url: string;
  revoke: () => void;
}

export function buildReceiptPdfFilename(receiptNumber: string): string {
  const sanitized = receiptNumber.trim().replace(/[^\w.-]+/gu, '-').replace(/^-+|-+$/gu, '');
  return `receipt-${sanitized || 'bill'}.pdf`;
}

export function resolveArchivedReceiptPdfUrl(bill: SavedBill): string {
  return bill.content.receiptPdf ? resolvePublicFileUrl(bill.content.receiptPdf) : '';
}

async function fetchBrowserAsset(path: string, name: string): Promise<Uint8Array> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length) throw new Error(`${name} is empty.`);
  return bytes;
}

function assertValidPdfBlob(blob: Blob): Blob {
  if (blob.type !== 'application/pdf' || blob.size === 0) {
    throw new Error('रसिद PDF तयार भएन।');
  }
  return blob;
}

export async function createReceiptPdfBlob(
  bill: SavedBill,
  copies: number,
  options: {
    voided?: boolean;
    branding?: Partial<CompanyBrandingOptions>;
    branches?: readonly OrganizationBranch[];
    showCopyLabel?: boolean;
    copyNumberStart?: number;
  } = {},
): Promise<Blob> {
  const { createReceiptPdfBytes } = await import('./receipt-pdf-generator');
  const bytes = await createReceiptPdfBytes(bill, copies, {
    ...options,
    loadAsset: fetchBrowserAsset,
  });
  const pdfBytes = new ArrayBuffer(bytes.length);
  new Uint8Array(pdfBytes).set(bytes);
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

export async function fetchArchivedReceiptPdfBlob(
  bill: SavedBill,
  options: { voided?: boolean; fetcher?: typeof fetch } = {},
): Promise<Blob | null> {
  if (options.voided || !bill.content.receiptPdf) return null;
  const publicUrl = resolveArchivedReceiptPdfUrl(bill);
  if (!publicUrl) return null;

  const fetchImpl = options.fetcher ?? fetch;
  try {
    const response = await fetchImpl(publicUrl, { cache: 'no-store' });
    if (!response.ok) return null;
    const storedBlob = await response.blob();
    if (storedBlob.size > 0 && (!storedBlob.type || storedBlob.type === 'application/pdf')) {
      return storedBlob.type === 'application/pdf'
        ? storedBlob
        : new Blob([storedBlob], { type: 'application/pdf' });
    }
  } catch {
    // Fall back to regenerating the PDF client-side when archived download fails.
  }
  return null;
}

export async function resolveBillPdfBlob(
  bill: SavedBill,
  options: BillPdfOptions,
): Promise<Blob> {
  const createPdf = options.createPdfBlob ?? createReceiptPdfBlob;

  if (options.mode === 'archive') {
    const blob = await createPdf(bill, 1, {
      voided: options.voided ?? false,
      branding: options.branding,
      branches: options.branches,
      showCopyLabel: options.showCopyLabel ?? false,
    });
    return assertValidPdfBlob(blob);
  }

  if (options.mode === 'download') {
    const hasExplicitBranding = Boolean(
      options.branding && Object.keys(options.branding).length > 0,
    );
    if (!hasExplicitBranding && !options.voided) {
      const archivedBlob = await fetchArchivedReceiptPdfBlob(bill, {
        voided: options.voided,
        fetcher: options.fetcher,
      });
      if (archivedBlob) return archivedBlob;
    }

    const blob = await createPdf(bill, 1, {
      voided: options.voided ?? false,
      branding: options.branding,
      branches: options.branches,
      showCopyLabel: options.showCopyLabel ?? false,
    });
    return assertValidPdfBlob(blob);
  }

  const copyCount = Math.max(1, Math.min(5, Math.floor(options.copies ?? 1)));
  const blob = await createPdf(bill, copyCount, {
    voided: options.voided ?? false,
    branding: options.branding,
    branches: options.branches,
    showCopyLabel: options.showCopyLabel ?? true,
    copyNumberStart: options.copyNumberStart,
  });
  return assertValidPdfBlob(blob);
}

export async function generateAndUploadReceiptPdf(
  bill: SavedBill,
  options: {
    branding?: Partial<CompanyBrandingOptions>;
    branches?: readonly OrganizationBranch[];
    voided?: boolean;
    showCopyLabel?: boolean;
    createPdfBlob?: typeof createReceiptPdfBlob;
    upload?: typeof uploadFile;
  } = {},
): Promise<StoredFileReference> {
  const blob = await resolveBillPdfBlob(bill, {
    mode: 'archive',
    branding: options.branding,
    branches: options.branches,
    voided: options.voided,
    showCopyLabel: options.showCopyLabel,
    createPdfBlob: options.createPdfBlob,
  });

  const filename = buildReceiptPdfFilename(bill.receiptNumber);
  const file = new File([blob], filename, { type: 'application/pdf' });
  const upload = options.upload ?? uploadFile;
  const uploaded = await upload(file, {
    validation: {
      allowedMimeTypes: ['application/pdf'],
      allowedExtensions: ['.pdf'],
    },
  });

  return toStoredFileReference(uploaded);
}

export async function archiveGeneratedBillPdf(
  bill: SavedBill,
  options: {
    branding?: Partial<CompanyBrandingOptions>;
    branches?: readonly OrganizationBranch[];
    createPdfBlob?: typeof createReceiptPdfBlob;
    upload?: typeof uploadFile;
    attach?: typeof attachReceiptPdfToBill;
  } = {},
): Promise<SavedBill> {
  const storedPdf = await generateAndUploadReceiptPdf(bill, {
    branding: options.branding,
    branches: options.branches,
    createPdfBlob: options.createPdfBlob,
    upload: options.upload,
  });

  const attach = options.attach ?? attachReceiptPdfToBill;
  return attach(bill, storedPdf);
}

export async function createBillPreviewPdf(
  bill: SavedBill,
  options: Omit<BillPdfOptions, 'mode'> = {},
): Promise<BillPdfOutput> {
  const blob = await resolveBillPdfBlob(bill, { ...options, mode: 'preview' });
  const url = URL.createObjectURL(blob);
  return {
    blob,
    url,
    revoke: () => URL.revokeObjectURL(url),
  };
}

export async function createBillPrintPdf(
  bill: SavedBill,
  options: Omit<BillPdfOptions, 'mode'> = {},
): Promise<BillPdfOutput> {
  const blob = await resolveBillPdfBlob(bill, { ...options, mode: 'print' });
  const url = URL.createObjectURL(blob);
  return {
    blob,
    url,
    revoke: () => URL.revokeObjectURL(url),
  };
}

export async function downloadBillPdf(
  bill: SavedBill,
  options: Omit<BillPdfOptions, 'mode' | 'copies'> = {},
): Promise<void> {
  const blob = await resolveBillPdfBlob(bill, { ...options, mode: 'download' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = buildReceiptPdfFilename(bill.receiptNumber);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
