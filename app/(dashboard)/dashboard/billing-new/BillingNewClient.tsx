'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Car, FileText } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useOrganization } from '@/contexts/organization-context';
import { BillingWorkspace } from '@/features/billing/components/create-bill/BillingWorkspace';
import { useGroupedSettingsQuery } from '@/features/settings/hooks/useGroupedSettings';
import { useTranslations } from '@/utils/translations';

const GeneralBillingWorkspace = dynamic(
  () => import('@/features/billing/components/create-bill/GeneralBillingWorkspace').then((mod) => mod.GeneralBillingWorkspace),
  {
    ssr: false,
    loading: () => <LoadingSpinner size="sm" label="बिलिङ कार्यक्षेत्र लोड हुँदैछ..." className="py-10" />,
  },
);

export function BillingNewClient() {
  const { organization } = useOrganization();
  const groupedSettingsQuery = useGroupedSettingsQuery(undefined, { requireGeneralBilling: true });
  const { t } = useTranslations();
  const [billingMode, setBillingMode] = useState<'membership' | 'general'>('membership');
  const generalBillingEnabled = groupedSettingsQuery.data
    ? groupedSettingsQuery.data.settings.generalBilling.enabled === true
    : organization.featureFlags?.generalBilling === true;

  return (
    <div className="space-y-3">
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
      ) : null}
      {generalBillingEnabled && billingMode === 'general' ? <GeneralBillingWorkspace /> : null}
      <div className={generalBillingEnabled && billingMode === 'general' ? 'hidden' : undefined}>
        <BillingWorkspace />
      </div>
    </div>
  );
}
