'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/use-toast';
import { organizationConfig } from '@/constants/organization';
import { createBill } from '@/features/billing/api/bill-resource.api';
import type { CreateBillInput } from '@/features/billing/model/bill.types';
import { archiveGeneratedBillPdf } from '@/features/receipts/services/receipt-pdf-archive';
import {
  billsV1Keys,
  dashboardKeys,
  receiptsKeys,
  reportsKeys,
} from '@/lib/query/query-keys';
import { DEFAULT_COMPANY_BRANDING } from '@/shared/document-generation/components/CompanyBranding';

export function useCreateBill() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const mutation = useMutation({
    mutationFn: async (input: CreateBillInput) => {
      const savedBill = await createBill(input);
      try {
        return await archiveGeneratedBillPdf(savedBill, {
          branding: DEFAULT_COMPANY_BRANDING,
          branches: organizationConfig.branches,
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
