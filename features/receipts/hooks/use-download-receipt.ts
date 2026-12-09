'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { createReceiptPdfBlob } from '@/features/receipts/services/receipt-document.service';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import { resolvePublicFileUrl } from '@/shared/files';

export function useDownloadReceipt() {
	const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
	const { records: billingEntities } = useBillingEntities();
	const { toast } = useToast();
	const { organization } = useOrganization();

	const downloadReceipt = async (receipt: ReceiptRecord) => {
		if (downloadingReceiptId) return;
		setDownloadingReceiptId(receipt.id);
		try {
			let blob: Blob | null = null;
			if (receipt.status !== 'CANCELLED' && receipt.bill.content.receiptPdf) {
				const publicUrl = resolvePublicFileUrl(receipt.bill.content.receiptPdf);
				if (publicUrl) {
					try {
						const response = await fetch(publicUrl, { cache: 'no-store' });
						if (response.ok) {
							const storedBlob = await response.blob();
							if (storedBlob.size > 0 && (!storedBlob.type || storedBlob.type === 'application/pdf')) {
								blob = storedBlob;
							}
						}
					} catch {
						// Fall back to local PDF generation if public file fetch fails.
					}
				}
			}

			if (!blob) {
				blob = await createReceiptPdfBlob(receipt.bill, 1, {
					voided: receipt.status === 'CANCELLED',
					branding: resolveBillBranding(receipt.bill, billingEntities, organization),
					branches: organization.branches,
					showCopyLabel: false,
				});
				if (blob.type !== 'application/pdf' || blob.size === 0) {
					throw new Error('रसिदको PDF तयार भएन। कृपया पुनः प्रयास गर्नुहोस्।');
				}
			}
			const url = URL.createObjectURL(blob);
			const link = document.createElement('a');
			link.href = url;
			link.download = `receipt-${receipt.receiptNumber.replace(/[^\w.-]+/gu, '-')}.pdf`;
			link.click();
			window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
		} catch (cause) {
			toast({
				title: 'रसिद डाउनलोड गर्न सकिएन',
				description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
		} finally {
			setDownloadingReceiptId(null);
		}
	};

	return { downloadReceipt, downloadingReceiptId };
}
