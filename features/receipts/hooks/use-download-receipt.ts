'use client';

import { useState } from 'react';
import { useToast } from '@/components/ui/use-toast';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { downloadBillPdf } from '@/features/receipts/services/receipt-document.service';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';

export function useDownloadReceipt() {
	const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
	const { records: billingEntities } = useBillingEntities();
	const { toast } = useToast();
	const { organization } = useOrganization();

	const downloadReceipt = async (receipt: ReceiptRecord) => {
		if (downloadingReceiptId) return;
		setDownloadingReceiptId(receipt.id);
		try {
			await downloadBillPdf(receipt.bill, {
				voided: receipt.status === 'CANCELLED',
				branding: resolveBillBranding(receipt.bill, billingEntities, organization),
				branches: organization.branches,
			});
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
