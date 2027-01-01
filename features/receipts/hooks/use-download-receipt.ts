'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/use-toast';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { fetchBillingEntities } from '@/features/administration/billing-entities/api/billing-entities.api';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { downloadBillPdf } from '@/features/receipts/services/receipt-document.service';
import type { ReceiptPageSize } from '@/features/settings/api/grouped-settings.api';
import { administrationKeys } from '@/lib/query/query-keys';
import { extractResolvedLogoUrl, resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';

export function useDownloadReceipt() {
	const [downloadingReceiptId, setDownloadingReceiptId] = useState<string | null>(null);
	const queryClient = useQueryClient();
	const { bootstrap } = useBootstrapContext();
	const { records: billingEntities } = useBillingEntities({ enabled: false });
	const { toast } = useToast();
	const { organization } = useOrganization();

	const downloadReceipt = async (receipt: ReceiptRecord, pageSize?: ReceiptPageSize) => {
		if (downloadingReceiptId) return;
		setDownloadingReceiptId(receipt.id);
		try {
			const resolvedBillingEntities = (
				billingEntities.length > 0 || bootstrap?.hasBillingEntities
					? billingEntities
					: await queryClient
						.fetchQuery({
							queryKey: administrationKeys.billingEntities(),
							queryFn: fetchBillingEntities,
						})
						.catch(() => billingEntities)
			);
			const settingsLogoUrl = extractResolvedLogoUrl(bootstrap?.settingsResolved);
			const baseBranding = resolveBillBranding(
				receipt.bill,
				resolvedBillingEntities,
				organization,
				organization.receiptTemplate,
				settingsLogoUrl,
			);
			await downloadBillPdf(receipt.bill, {
				voided: receipt.status === 'CANCELLED',
				branding: pageSize ? { ...baseBranding, pageSize } : baseBranding,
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
