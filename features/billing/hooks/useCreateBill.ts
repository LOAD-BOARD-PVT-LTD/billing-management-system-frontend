'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { createBill } from '@/features/billing/api/bill-resource.api';
import { isBillingBranchAllowed } from '@/features/billing/utils/billing-branch-access';
import type { CreateBillInput } from '@/features/billing/model/bill.types';
import { archiveGeneratedBillPdf } from '@/features/receipts/services/receipt-document.service';
import {
  billingKeys,
  billsV1Keys,
  dashboardKeys,
  receiptsKeys,
  reportsKeys,
  vehicleResourceKeys,
} from '@/lib/query/query-keys';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';

export function useCreateBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const { organization } = useOrganization();
  const { records: billingEntities } = useBillingEntities();

  const mutation = useMutation({
    mutationFn: async (input: CreateBillInput) => {
      if (!isBillingBranchAllowed(input.details.branchId, user?.branchId)) {
        throw new Error('तपाईंलाई तोकिएको शाखाबाट मात्र बिल बनाउन मिल्छ।');
      }
      const savedBill = await createBill(input);
      try {
        return await archiveGeneratedBillPdf(savedBill, {
          branding: resolveBillBranding(savedBill, billingEntities, organization),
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
    error: mutation.error instanceof Error ? mutation.error.message : null,
  };
}
