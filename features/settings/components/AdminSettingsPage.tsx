'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search, Settings2, X } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toNepaliDigits } from '@/utils/numbers';
import { SETTINGS_CATEGORIES, SETTINGS_ENTRIES, type SettingsCategoryId } from '@/features/settings/model/settings-catalog';
import { SettingsEntryCard } from '@/features/settings/components/SettingsEntryCard';
import {
  administrationKeys,
  billingRulesKeys,
  bootstrapKeys,
  settingsKeys,
  smsKeys,
} from '@/lib/query/query-keys';

function SettingsTabFallback() {
  return <LoadingSpinner size="sm" label="सेटिङ लोड हुँदैछ..." className="py-8" />;
}

const FiscalYearManagement = dynamic(
  () => import('@/features/settings/components/FiscalYearManagement').then((mod) => mod.FiscalYearManagement),
  { ssr: false, loading: SettingsTabFallback },
);
const ReceiptCancelWindowControl = dynamic(
  () => import('@/features/settings/components/ReceiptCancelWindowControl').then((mod) => mod.ReceiptCancelWindowControl),
  { ssr: false, loading: SettingsTabFallback },
);
const TqmsSanghBranchFilterControl = dynamic(
  () => import('@/features/settings/components/TqmsSanghBranchFilterControl').then((mod) => mod.TqmsSanghBranchFilterControl),
  { ssr: false, loading: SettingsTabFallback },
);
const TqmsDataSyncControl = dynamic(
  () => import('@/features/settings/components/TqmsDataSyncControl').then((mod) => mod.TqmsDataSyncControl),
  { ssr: false, loading: SettingsTabFallback },
);
const DisplacedTaggingControl = dynamic(
  () => import('@/features/settings/components/DisplacedTaggingControl').then((mod) => mod.DisplacedTaggingControl),
  { ssr: false, loading: SettingsTabFallback },
);
const LinkedFeeRulesManager = dynamic(
  () => import('@/features/billing-rules/components/configuration/LinkedFeeRulesManager').then((mod) => mod.LinkedFeeRulesManager),
  { ssr: false, loading: SettingsTabFallback },
);
const ArrearsRuleSettingsControl = dynamic(
  () => import('@/features/vehicle/compliance/components/ArrearsRuleSettingsControl').then((mod) => mod.ArrearsRuleSettingsControl),
  { ssr: false, loading: SettingsTabFallback },
);
const VatSettingsControl = dynamic(
  () => import('@/features/settings/components/VatSettingsControl').then((mod) => mod.VatSettingsControl),
  { ssr: false, loading: SettingsTabFallback },
);
const MahasangReportSettingsControl = dynamic(
  () => import('@/features/settings/components/MahasangReportSettingsControl').then((mod) => mod.MahasangReportSettingsControl),
  { ssr: false, loading: SettingsTabFallback },
);
const InsuranceEligibilityControl = dynamic(
  () => import('@/features/settings/components/InsuranceEligibilityControl').then((mod) => mod.InsuranceEligibilityControl),
  { ssr: false, loading: SettingsTabFallback },
);
const SmsProviderSettingsControl = dynamic(
  () => import('@/features/notifications/components/SmsProviderSettingsControl').then((mod) => mod.SmsProviderSettingsControl),
  { ssr: false, loading: SettingsTabFallback },
);
const SmsTemplatesControl = dynamic(
  () => import('@/features/notifications/components/SmsTemplatesControl').then((mod) => mod.SmsTemplatesControl),
  { ssr: false, loading: SettingsTabFallback },
);

const DEFAULT_CATEGORY: SettingsCategoryId = 'billing-receipts';

export function AdminSettingsPage() {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryCategory = searchParams.get('tab');
  const selectedCategory = SETTINGS_CATEGORIES.some((category) => category.id === queryCategory)
    ? queryCategory as SettingsCategoryId
    : DEFAULT_CATEGORY;
  const [search, setSearch] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pendingFocus, setPendingFocus] = useState<{ category: SettingsCategoryId; entryId: string } | null>(null);

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await Promise.allSettled([
        queryClient.invalidateQueries({ queryKey: bootstrapKeys.all }),
        queryClient.invalidateQueries({ queryKey: settingsKeys.all }),
        queryClient.invalidateQueries({ queryKey: billingRulesKeys.all }),
        queryClient.invalidateQueries({ queryKey: administrationKeys.all }),
        queryClient.invalidateQueries({ queryKey: smsKeys.all }),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return [];
    return SETTINGS_ENTRIES.filter((entry) => `${entry.title} ${entry.description} ${entry.unavailableReason ?? ''} ${(entry.searchTerms ?? []).join(' ')}`.toLocaleLowerCase().includes(query));
  }, [search]);

  const setCategory = (category: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (category === DEFAULT_CATEGORY) next.delete('tab');
    else next.set('tab', category);
    const query = next.toString();
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  useEffect(() => {
    if (!pendingFocus || selectedCategory !== pendingFocus.category) return;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(pendingFocus.entryId);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target?.focus({ preventScroll: true });
      setPendingFocus(null);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingFocus, selectedCategory]);

  const selectSearchResult = (category: SettingsCategoryId, entryId: string) => {
    setPendingFocus({ category, entryId });
    setCategory(category);
    setSearch('');
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="animate-dash-enter space-y-4 rounded-2xl border border-border/80 bg-gradient-to-r from-card via-card to-primary/[0.03] p-4 shadow-sm sm:p-5">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15"><Settings2 className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">एडमिन सेटिङ्स</h1>
                <Badge variant="outline" className="border-primary/20 bg-primary/5 text-[11px] font-medium text-primary">
                  {toNepaliDigits(SETTINGS_CATEGORIES.length)} समूह
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">प्रणालीका सेटिङ्स, बिलिङ नीतिहरू तथा एकीकृत सेवाहरू व्यवस्थापन गर्नुहोस्।</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="self-start gap-2 sm:self-auto"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            ताजा गर्नुहोस्
          </Button>
        </header>

        <div className="relative max-w-lg">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="सेटिङ खोज्नुहोस्: VAT, रसिद, TQMS, SMS..." aria-label="सेटिङ खोज्नुहोस्" aria-expanded={Boolean(search.trim())} aria-controls="settings-search-results" className="h-10 rounded-xl bg-background pl-9 pr-9 text-sm shadow-xs" />
          {search ? <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted" aria-label="खोज हटाउनुहोस्" onClick={() => setSearch('')}><X className="h-3.5 w-3.5" /></button> : null}
          {search.trim() ? (
            <div id="settings-search-results" className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-lg" role="region" aria-label="सेटिङ खोज परिणाम">
              {filteredEntries.length ? filteredEntries.map((entry) => {
                const category = SETTINGS_CATEGORIES.find((item) => item.id === entry.category);
                const isAvailable = Boolean(entry.href) || ['receipt-fiscal-year-control', 'receipt-cancel-window', 'insurance-eligibility', 'related-fee-rules', 'sms-templates', 'tqms-branch-filter', 'tqms-data-sync', 'displaced-tags', 'paid-expired-rules', 'monthly-payment-rules', 'organization-vat', 'mahasang-report-defaults'].includes(entry.id);
                return <button key={entry.id} type="button" className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-accent" onClick={() => selectSearchResult(entry.category, entry.id)}><span><span className="block text-xs font-medium">{entry.title}</span><span className="mt-0.5 block text-[10px] text-muted-foreground">{category?.label}</span></span><span className="mt-0.5 text-[10px] text-muted-foreground">{isAvailable ? 'उपलब्ध' : 'जडान छैन'}</span></button>;
              }) : <p className="px-3 py-4 text-xs text-muted-foreground">मिल्दो सेटिङ भेटिएन।</p>}
            </div>
          ) : null}
        </div>
      </div>

      <Tabs value={selectedCategory} onValueChange={setCategory}>
        <div className="overflow-x-auto rounded-xl border border-border/80 bg-card p-1.5 shadow-sm">
          <TabsList className="inline-flex h-auto min-w-full justify-start gap-1 bg-transparent p-0 md:grid md:grid-cols-6">
            {SETTINGS_CATEGORIES.map((category) => {
              const Icon = category.icon;
              return <TabsTrigger key={category.id} value={category.id} className="h-9 shrink-0 gap-2 rounded-lg px-3 text-xs transition-all data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:shadow-sm md:w-full"><Icon className="h-3.5 w-3.5" aria-hidden="true" /><span>{category.label}</span></TabsTrigger>;
            })}
          </TabsList>
        </div>

        {SETTINGS_CATEGORIES.map((category) => (
          <TabsContent key={category.id} value={category.id} className="mt-4 space-y-3 focus-visible:outline-none">
            <div className="mb-3"><h2 className="text-base font-semibold">{category.label}</h2><p className="mt-0.5 text-xs text-muted-foreground">{category.description}</p></div>
            <div className="grid gap-3 xl:grid-cols-2">
              {SETTINGS_ENTRIES.filter((entry) => entry.category === category.id).map((entry) => (
                entry.id === 'receipt-fiscal-year-control'
                  ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><FiscalYearManagement /></div>
                  : entry.id === 'receipt-cancel-window'
                    ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><ReceiptCancelWindowControl /></div>
                    : entry.id === 'insurance-eligibility'
                      ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><InsuranceEligibilityControl /></div>
                      : entry.id === 'related-fee-rules'
                      ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><LinkedFeeRulesManager /></div>
                      : entry.id === 'paid-expired-rules'
                        ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrearsRuleSettingsControl section="paidExpired" /></div>
                        : entry.id === 'monthly-payment-rules'
                          ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring"><ArrearsRuleSettingsControl section="monthlyPaid" /></div>
                          : entry.id === 'sms-templates'
                            ? <div key={entry.id} id={entry.id} tabIndex={-1} className="space-y-4 scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><SmsProviderSettingsControl /><SmsTemplatesControl /></div>
                            : entry.id === 'tqms-branch-filter'
                        ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><TqmsSanghBranchFilterControl /></div>
                        : entry.id === 'tqms-data-sync'
                          ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><TqmsDataSyncControl /></div>
                          : entry.id === 'displaced-tags'
                            ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring"><DisplacedTaggingControl /></div>
                                : entry.id === 'organization-vat'
                                  ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><VatSettingsControl /></div>
                                  : entry.id === 'mahasang-report-defaults'
                                    ? <div key={entry.id} id={entry.id} tabIndex={-1} className="scroll-mt-28 outline-none focus-visible:ring-2 focus-visible:ring-ring xl:col-span-2"><MahasangReportSettingsControl /></div>
                  : <SettingsEntryCard key={entry.id} entry={entry} />
              ))}
            </div>
          </TabsContent>
        ))}
      </Tabs>

      <p className="text-[10px] text-muted-foreground">सेटिङको उपलब्धता हालको API तथा अनुमति अनुसार हुन्छ। संस्था र प्रयोगकर्ता परिवर्तनका लागि सम्बन्धित मोड्युल प्रयोग गर्नुहोस्।</p>
    </div>
  );
}
