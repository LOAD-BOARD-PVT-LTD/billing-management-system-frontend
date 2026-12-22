'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Layers3, RefreshCw, Settings2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/components/ui/use-toast';
import { derivePlatformFeatures } from '@/features/platform/utils/derive-platform-tenants';
import type { PlatformSettingKey } from '@/features/platform/types/platform.types';
import {
  updateGroupedSettingsSection,
  type GroupedSettingsContent,
} from '@/features/settings/api/grouped-settings.api';
import {
  useGroupedSettingsQuery,
  useInvalidateSettingsCache,
} from '@/features/settings/hooks/useGroupedSettings';
import { cn } from '@/utils/cn';

type BooleanToggleKey =
  | 'vat'
  | 'linkedFeeRules'
  | 'generalBilling'
  | 'smsSettings'
  | 'insuranceEligibility'
  | 'receiptCancelWindow'
  | 'displacedTagging';

const BOOLEAN_TOGGLE_KEYS = new Set<PlatformSettingKey>([
  'vat',
  'linkedFeeRules',
  'generalBilling',
  'smsSettings',
  'insuranceEligibility',
  'receiptCancelWindow',
  'displacedTagging',
]);

function applyFeatureToggle(
  current: GroupedSettingsContent,
  key: BooleanToggleKey,
  enabled: boolean,
): GroupedSettingsContent {
  switch (key) {
    case 'vat':
      return { ...current, vat: { ...current.vat, enabled } };
    case 'linkedFeeRules':
      return { ...current, linkedFeeRules: { ...current.linkedFeeRules, enabled } };
    case 'generalBilling':
      return { ...current, generalBilling: { enabled } };
    case 'smsSettings':
      return { ...current, smsSettings: { ...current.smsSettings, enabled } };
    case 'insuranceEligibility':
      return { ...current, insuranceEligibility: { ...current.insuranceEligibility, enabled } };
    case 'receiptCancelWindow':
      return { ...current, receiptCancelWindow: { ...current.receiptCancelWindow, enabled } };
    case 'displacedTagging':
      return { ...current, displacedTagging: { ...current.displacedTagging, enabled } };
  }
}

export function PlatformFeatureManagement({ compact = false }: { compact?: boolean }) {
  const settingsQuery = useGroupedSettingsQuery(undefined, { requireGeneralBilling: true });
  const invalidateSettings = useInvalidateSettingsCache();
  const { toast } = useToast();
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const groupedSettings = settingsQuery.data?.settings;
  const resourceIdHint = settingsQuery.data?.resourceId ?? null;
  const features = useMemo(
    () => derivePlatformFeatures(groupedSettings),
    [groupedSettings],
  );
  const enabledCount = features.filter((feature) => feature.enabled).length;

  const handleToggle = async (key: PlatformSettingKey, label: string, currentEnabled: boolean) => {
    if (!BOOLEAN_TOGGLE_KEYS.has(key) || savingKey) return;
    const nextEnabled = !currentEnabled;
    setSavingKey(key);
    try {
      await updateGroupedSettingsSection(
        (current) => applyFeatureToggle(current, key as BooleanToggleKey, nextEnabled),
        { sanghBranch: groupedSettings?.SanghBranch, resourceIdHint },
      );
      await invalidateSettings();
      toast({
        title: `${label} ${nextEnabled ? 'enabled' : 'disabled'}`,
        description: 'Updated SettingResource successfully.',
      });
    } catch (error) {
      toast({
        title: `Failed to update ${label}`,
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {!compact ? (
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#EA5A29]">
              Product entitlements
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Feature Management</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Manage live billing, compliance, SMS, and reporting modules persisted in SettingResource.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="gap-1.5 bg-white px-2.5 py-1 text-xs">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              {enabledCount} / {features.length} Enabled
            </Badge>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void settingsQuery.refetch()}
              disabled={settingsQuery.isFetching}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', settingsQuery.isFetching && 'animate-spin')} aria-hidden="true" />
              Refresh
            </Button>
            <Button asChild size="sm" variant="outline" className="gap-1.5">
              <Link href="/dashboard/settings">
                <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                Detailed Settings
              </Link>
            </Button>
          </div>
        </div>
      ) : null}

      {settingsQuery.error instanceof Error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
          Could not load SettingResource configuration: {settingsQuery.error.message}
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {features.map((feature) => {
          const isToggleable = BOOLEAN_TOGGLE_KEYS.has(feature.settingKey);
          const isBusy = savingKey === feature.settingKey;
          return (
            <Card key={feature.id} className="rounded-xl border-border/80 shadow-none transition-shadow hover:shadow-sm">
              <CardContent className="flex h-full flex-col justify-between gap-4 p-4">
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
                        <Layers3 className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <h2 className="text-sm font-semibold leading-snug">{feature.label}</h2>
                        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                          {feature.category}
                        </span>
                      </div>
                    </div>

                    {isToggleable ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={feature.enabled}
                        aria-label={`Toggle ${feature.label}`}
                        disabled={settingsQuery.isLoading || Boolean(savingKey)}
                        onClick={() => void handleToggle(feature.settingKey, feature.label, feature.enabled)}
                        className={cn(
                          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA5A29] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
                          feature.enabled ? 'bg-emerald-600' : 'bg-slate-200',
                        )}
                      >
                        <span
                          className={cn(
                            'pointer-events-none block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                            feature.enabled ? 'translate-x-4' : 'translate-x-0',
                          )}
                        />
                      </button>
                    ) : (
                      <Badge variant={feature.enabled ? 'default' : 'outline'} size="sm">
                        {feature.enabled ? 'Configured' : 'Unconfigured'}
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{feature.description}</p>
                </div>

                <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-[11px]">
                  <span className={cn('font-medium', feature.enabled ? 'text-emerald-700' : 'text-muted-foreground')}>
                    {isBusy ? 'Saving...' : feature.enabled ? 'Active' : 'Disabled'}
                    {feature.detail ? ` · ${feature.detail}` : ''}
                  </span>
                  <Link href="/dashboard/settings" className="inline-flex items-center gap-1 font-medium text-[#EA5A29] hover:text-[#CE4522]">
                    Configure <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
