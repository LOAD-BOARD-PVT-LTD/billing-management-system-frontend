'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useToast } from '@/components/ui/use-toast';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { fetchBillingEntities } from '@/features/administration/billing-entities/api/billing-entities.api';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { recordReceiptPrint } from '@/features/receipts/api/bill-resource.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { createBillPrintPdf } from '@/features/receipts/services/receipt-document.service';
import type { ReceiptPageSize } from '@/features/settings/api/grouped-settings.api';
import { administrationKeys, receiptsKeys } from '@/lib/query/query-keys';
import { extractResolvedLogoUrl, resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';

export function usePrintReceipt() {
	const [printingReceiptId, setPrintingReceiptId] = useState<string | null>(null);
	const queryClient = useQueryClient();
	const { bootstrap } = useBootstrapContext();
	const { records: billingEntities } = useBillingEntities({ enabled: false });
	const { toast } = useToast();
	const { organization } = useOrganization();

	const printReceipt = async (receipt: ReceiptRecord, copies: number, pageSize?: ReceiptPageSize) => {
		if (printingReceiptId) return;
		const printWindow = window.open('', '_blank');
		if (!printWindow) {
			toast({
				title: 'रसिद प्रिन्ट गर्न सकिएन',
				description: 'पप-अप रोकिएको छ। यस साइटका लागि पप-अप अनुमति दिएर पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
			return;
		}
		printWindow.opener = null;

		setPrintingReceiptId(receipt.id);
		let url = '';
		let revokeUrl: (() => void) | null = null;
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
			const output = await createBillPrintPdf(receipt.bill, {
				copies,
				voided: receipt.status === 'CANCELLED',
				branding: pageSize ? { ...baseBranding, pageSize } : baseBranding,
				branches: organization.branches,
				copyNumberStart: receipt.printedCopyCount + 1,
			});
			url = output.url;
			revokeUrl = output.revoke;
			printWindow.location.href = url;
			await recordReceiptPrint(receipt.id, receipt.resourceContent ?? receipt.bill.content, receipt.externalContent, copies);
			await queryClient.invalidateQueries({ queryKey: receiptsKeys.lists() });
			printWindow.focus();
			toast({
				title: 'रसिद हेर्न तयार भयो',
				description: `${copies} प्रतिलिपि सहित रसिद नयाँ ट्याबमा खुल्यो। त्यहाँबाट आवश्यक भए प्रिन्ट गर्नुहोस्।`,
			});
		} catch (cause) {
			printWindow.close();
			revokeUrl?.();
			toast({
				title: 'रसिद प्रिन्ट गर्न सकिएन',
				description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
		} finally {
			if (revokeUrl) window.setTimeout(revokeUrl, 60_000);
			setPrintingReceiptId(null);
		}
	};

	return { printReceipt, printingReceiptId };
}
