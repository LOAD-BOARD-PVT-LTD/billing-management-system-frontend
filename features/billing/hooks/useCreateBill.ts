'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/use-toast';
import { useOrganization } from '@/contexts/organization-context';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { createBill } from '@/features/billing/api/bill-resource.api';
import type { CreateBillInput } from '@/features/billing/model/bill.types';
import { archiveGeneratedBillPdf } from '@/features/receipts/services/receipt-pdf-archive';
import { receiptsKeys } from '@/lib/query/query-keys';
import { resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';

export function useCreateBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { organization } = useOrganization();
  const { records: billingEntities } = useBillingEntities();

  const mutation = useMutation({
    mutationFn: async (input: CreateBillInput) => {
      const savedBill = await createBill(input);
      try {
        return await archiveGeneratedBillPdf(savedBill, {
          branding: resolveBillBranding(savedBill, billingEntities),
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
    onSuccess: () => queryClient.invalidateQueries({ queryKey: receiptsKeys.lists() }),
  });

  return {
    create: mutation.mutateAsync,
    isSaving: mutation.isPending,
    error: mutation.error instanceof Error ? mutation.error.message : null,
  };
}
