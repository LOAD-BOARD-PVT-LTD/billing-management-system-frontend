'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { createBill } from '@/features/billing/api/bill-resource.api';
import { isBillingBranchAllowed } from '@/features/billing/utils/billing-branch-access';
import type { CreateBillInput } from '@/features/billing/model/bill.types';
import { archiveGeneratedBillPdf } from '@/features/receipts/services/receipt-document.service';
import { isApiError } from '@/lib/api/errors';
import {
  billingKeys,
  billsV1Keys,
  dashboardKeys,
  receiptsKeys,
  reportsKeys,
  vehicleResourceKeys,
} from '@/lib/query/query-keys';
import { extractResolvedLogoUrl, resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';

export function formatCreateBillError(error: unknown): string | null {
  if (!error) return null;
  const rawMessage = error instanceof Error ? error.message : String(error);
  const apiError = isApiError(error) ? error : null;
  const payload = apiError?.payload;
  const payloadCode = (
    payload && typeof payload === 'object' && 'code' in payload && typeof (payload as { code?: unknown }).code === 'string'
      ? (payload as { code: string }).code
      : payload && typeof payload === 'object' && 'error_code' in payload && typeof (payload as { error_code?: unknown }).error_code === 'string'
        ? (payload as { error_code: string }).error_code
        : ''
  );
  const combined = `${apiError?.code ?? ''} ${payloadCode} ${apiError?.detail ?? ''} ${rawMessage}`.toUpperCase();
  if (combined.includes('VALIDITY_PERIOD_OVERLAP')) {
    const cleanDetail = (apiError?.detail || rawMessage || '').trim();
    const hasUsefulDetail = cleanDetail && !cleanDetail.toUpperCase().startsWith('REQUEST FAILED');
    return hasUsefulDetail
      ? `यो सवारीको पहिले नै भुक्तानी भइसकेको आवधिक म्यादसँग नयाँ आवधिक शुल्कको अवधि खप्टिएको वा कम छ। (${cleanDetail}) [VALIDITY_PERIOD_OVERLAP]`
      : 'यो सवारीको पहिले नै भुक्तानी भइसकेको आवधिक म्यादसँग नयाँ आवधिक शुल्कको अवधि खप्टिएको वा कम छ। आवधिक म्याद पहिलेको म्यादभन्दा पछि हुनुपर्छ। (VALIDITY_PERIOD_OVERLAP)';
  }
  if (combined.includes('VEHICLE_NOT_IN_TENANT_LIST')) {
    return 'यो सवारी हालको संघ शाखाको सूचीमा दर्ता छैन। बिल बनाउन मिल्दैन। (VEHICLE_NOT_IN_TENANT_LIST)';
  }
  if (combined.includes('BRANCH_UNAVAILABLE')) {
    return 'यो सवारी वा शाखा हाल बिलिङका लागि उपलब्ध छैन। कृपया शाखा/संघ विवरण जाँच गर्नुहोस्। (BRANCH_UNAVAILABLE)';
  }
  return rawMessage;
}

export function useCreateBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const { bootstrap } = useBootstrapContext();
  const rawBootstrapBranchId = bootstrap?.user?.branchId ?? bootstrap?.user?.branch_id;
  const bootstrapBranchId = typeof rawBootstrapBranchId === 'string' || typeof rawBootstrapBranchId === 'number'
    ? String(rawBootstrapBranchId).trim()
    : '';
  const effectiveAssignedBranchId = user?.branchId?.trim() || bootstrapBranchId || undefined;
  const { organization } = useOrganization();
  const { records: billingEntities } = useBillingEntities();

  const mutation = useMutation({
    mutationFn: async (input: CreateBillInput) => {
      if (!isBillingBranchAllowed(input.details.branchId, effectiveAssignedBranchId, user?.role)) {
        throw new Error('तपाईंलाई तोकिएको शाखाबाट मात्र बिल बनाउन मिल्छ।');
      }
      const savedBill = await createBill(input);
      try {
        const settingsLogoUrl = extractResolvedLogoUrl(bootstrap?.settingsResolved);
        return await archiveGeneratedBillPdf(savedBill, {
          branding: resolveBillBranding(
            savedBill,
            billingEntities,
            organization,
            organization.receiptTemplate,
            settingsLogoUrl,
          ),
          branches: organization.branches,
        });
      } catch (err) {
        toast({
          title: 'बिल सुरक्षित भयो, तर PDF सर्भरमा सेभ भएन',
          description: err instanceof Error ? err.message : 'PDF फाइल अपलोड गर्दा समस्या आयो।',
          variant: 'destructive',
        });
        return savedBill;
      }
    },
    onSuccess: () => Promise.all([
      queryClient.invalidateQueries({ queryKey: receiptsKeys.all }),
      queryClient.invalidateQueries({ queryKey: billingKeys.all }),
      queryClient.invalidateQueries({ queryKey: vehicleResourceKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['bills'] }),
      queryClient.invalidateQueries({ queryKey: ['members'] }),
      queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
      queryClient.invalidateQueries({ queryKey: reportsKeys.all }),
      queryClient.invalidateQueries({ queryKey: billsV1Keys.all }),
    ]),
  });

  return {
    create: mutation.mutateAsync,
    isSaving: mutation.isPending,
    error: mutation.error ? formatCreateBillError(mutation.error) : null,
  };
}
