'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { useQueryClient } from '@tanstack/react-query';
import { Car, FileText, RefreshCw } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useOrganization } from '@/contexts/organization-context';
import { BillingWorkspace } from '@/features/billing/components/create-bill/BillingWorkspace';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import {
  administrationKeys,
  billingKeys,
  billingRulesKeys,
  bootstrapKeys,
  receiptsKeys,
  settingsKeys,
  tqmsVehicleTypeKeys,
  vehicleBlacklistKeys,
  vehicleTypeKeys,
} from '@/lib/query/query-keys';
import { useTranslations } from '@/utils/translations';

const GeneralBillingWorkspace = dynamic(
  () => import('@/features/billing/components/create-bill/GeneralBillingWorkspace').then((mod) => mod.GeneralBillingWorkspace),
  {
    ssr: false,
    loading: () => <LoadingSpinner size="sm" label="बिलिङ कार्यक्षेत्र लोड हुँदैछ..." className="py-10" />,
  },
);

export function BillingNewClient() {
  const queryClient = useQueryClient();
  const { organization } = useOrganization();
  const groupedSettingsQuery = useGroupedSettingsQuery(undefined, { requireGeneralBilling: true });
  const { t } = useTranslations();
  const [billingMode, setBillingMode] = useState<'membership' | 'general'>('membership');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const generalBillingEnabled = groupedSettingsQuery.data
    ? groupedSettingsQuery.data.settings.generalBilling.enabled === true
    : organization.featureFlags?.generalBilling === true;

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
        queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
        queryClient.invalidateQueries({ queryKey: billingRulesKeys.all }),
        queryClient.invalidateQueries({ queryKey: billingKeys.all }),
        queryClient.invalidateQueries({ queryKey: administrationKeys.all }),
        queryClient.invalidateQueries({ queryKey: vehicleTypeKeys.all }),
        queryClient.invalidateQueries({ queryKey: tqmsVehicleTypeKeys.all }),
        queryClient.invalidateQueries({ queryKey: vehicleBlacklistKeys.all }),
        queryClient.invalidateQueries({ queryKey: receiptsKeys.all }),
        groupedSettingsQuery.refetch(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {generalBillingEnabled ? (
          <Tabs
            value={billingMode}
            onValueChange={(value) => setBillingMode(value as 'membership' | 'general')}
          >
            <TabsList aria-label="बिलिङ प्रकार" className="grid h-auto w-full grid-cols-2 sm:inline-grid sm:w-auto">
              <TabsTrigger value="membership" className="gap-2">
                <Car aria-hidden="true" className="size-4" />
                {t('navigation.membershipBilling')}
              </TabsTrigger>
              <TabsTrigger value="general" className="gap-2">
                <FileText aria-hidden="true" className="size-4" />
                {t('navigation.generalBilling')}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        ) : <div />}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleRefresh()}
          disabled={isRefreshing}
          className="ml-auto gap-2"
        >
          <RefreshCw className={`size-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
          ताजा गर्नुहोस्
        </Button>
      </div>
      {billingMode === 'general' && generalBillingEnabled
        ? <GeneralBillingWorkspace />
        : <BillingWorkspace />}
    </div>
  );
}
