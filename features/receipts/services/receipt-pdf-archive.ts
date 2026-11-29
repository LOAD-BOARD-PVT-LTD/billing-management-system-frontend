import type { OrganizationBranch } from '@/constants/organization';
import { attachReceiptPdfToBill } from '@/features/billing/api/bill-resource.api';
import type { SavedBill } from '@/features/billing/model/bill.types';
import { createReceiptPdfBlob } from '@/features/receipts/services/receipt-document.service';
import type { CompanyBrandingOptions } from '@/shared/document-generation/types/document.types';
import { toStoredFileReference, uploadFile, type StoredFileReference } from '@/shared/files';

export function buildReceiptPdfFilename(receiptNumber: string): string {
  const sanitized = receiptNumber.trim().replace(/[^\w.-]+/gu, '-').replace(/^-+|-+$/gu, '');
  return `receipt-${sanitized || 'bill'}.pdf`;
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
  const createPdf = options.createPdfBlob ?? createReceiptPdfBlob;
  const upload = options.upload ?? uploadFile;

  const blob = await createPdf(bill, 1, {
    voided: options.voided ?? false,
    branding: options.branding,
    branches: options.branches,
    showCopyLabel: options.showCopyLabel ?? false,
  });

  if (blob.type !== 'application/pdf' || blob.size === 0) {
    throw new Error('रसिद PDF तयार भएन।');
  }

  const filename = buildReceiptPdfFilename(bill.receiptNumber);
  const file = new File([blob], filename, { type: 'application/pdf' });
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
