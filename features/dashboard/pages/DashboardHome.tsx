'use client';

import dynamic from 'next/dynamic';
import { useMemo, useState, type CSSProperties } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CollectionSummary } from '@/features/dashboard/components/CollectionSummary';
import { DashboardMetrics } from '@/features/dashboard/components/DashboardMetrics';
import { QuickActions } from '@/features/dashboard/components/QuickActions';
import { RecentBillingTable } from '@/features/dashboard/components/RecentBillingTable';
import { SystemActivity } from '@/features/dashboard/components/SystemActivity';
import { dashboardData, type DashboardMetric } from '@/features/dashboard/data/dashboard-data';
import { useDashboardOverview } from '@/features/dashboard/hooks/useDashboardOverview';
import { useDashboardStatistics } from '@/features/dashboard/hooks/useDashboardStatistics';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import {
  buildAllVehicleTypeSegments,
  buildCollectionSummaryData,
  buildDashboardKpiMetrics,
  buildIncomeTrendData,
  buildPaymentMethodSummaryData,
  buildRecentBillingsData,
  buildSystemActivityData,
  buildVehicleBreakdownData,
  filterReceiptsByFiscalYear,
  resolveMemberStatisticsWithFallback,
} from '@/features/dashboard/utils/dashboard-analytics';
import { useMembers } from '@/features/members/hooks/use-members';
import { useMemberVehicles } from '@/features/members/hooks/use-member-vehicles';
import { calculateMembers } from '@/features/members/utils/member-calculations';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { useVehicleBlacklist } from '@/features/vehicle/blacklist/hooks/useVehicleBlacklist';
import { Role } from '@/types/auth';
import { formatFiscalYearForDisplay, generateNepaliFiscalYearOptions } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

const IncomeTrendChart = dynamic(
  () => import('@/features/dashboard/components/IncomeTrendChart').then((mod) => mod.IncomeTrendChart),
  {
    ssr: false,
    loading: () => <div className="h-[340px] animate-dash-shimmer rounded-xl border border-border/70 bg-muted/30" />,
  },
);

const VehicleBreakdown = dynamic(
  () => import('@/features/dashboard/components/VehicleBreakdown').then((mod) => mod.VehicleBreakdown),
  {
    ssr: false,
    loading: () => <div className="h-[340px] animate-dash-shimmer rounded-xl border border-border/70 bg-muted/30" />,
  },
);

export function DashboardHome() {
  const { user, hasRole } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const displayName = user?.name || user?.email || 'सदस्य';
  const roleLabel = hasRole(Role.SuperAdmin)
    ? 'सुपर प्रशासक'
    : hasRole(Role.Admin)
      ? 'प्रशासक'
      : 'कर्मचारी';

  const {
    fiscalYears: managedFiscalYears,
    isLoading: fiscalYearsLoading,
    reload: reloadFiscalYears,
  } = useFiscalYearManagement();
  const generatedFiscalYears = useMemo(() => generateNepaliFiscalYearOptions({
    yearsBack: 3,
    yearsForward: 1,
  }), []);

  const fiscalYearOptions = useMemo(() => {
    const unique = new Set<string>([
      ...(bootstrap?.fiscalYears?.selectableYears ?? []),
      ...managedFiscalYears.map((fy) => fy.id || fy.name).filter(Boolean),
      ...generatedFiscalYears,
    ]);
    return Array.from(unique);
  }, [bootstrap?.fiscalYears?.selectableYears, generatedFiscalYears, managedFiscalYears]);

  const defaultFiscalYear = managedFiscalYears.find((fy) => fy.isDefault)?.id
    ?? managedFiscalYears.find((fy) => fy.status === 'ACTIVE')?.id
    ?? bootstrap?.fiscalYears?.currentFiscalYear
    ?? fiscalYearOptions[0]
    ?? '';

  const { state: queryState, setQueryValues } = useUrlQueryState({ fiscalYear: '' });
  const fiscalYear = queryState.fiscalYear || defaultFiscalYear;
  const setSelectedFiscalYearOverride = (value: string) => {
    setQueryValues({ fiscalYear: value });
  };

  const hasBootstrapFiscalYears = Boolean(bootstrap?.fiscalYears?.currentFiscalYear);
  const fiscalYearReady = !bootstrapLoading && (!fiscalYearsLoading || hasBootstrapFiscalYears) && Boolean(fiscalYear);
  const [showFullBreakdown, setShowFullBreakdown] = useState(false);

  const overviewQuery = useDashboardOverview(
    fiscalYear || undefined,
    undefined,
    isProjectedApiEnabled && fiscalYearReady,
  );
  const projectedOverview = isProjectedApiEnabled ? (overviewQuery.data ?? null) : null;
  const overviewHasTruncatedBreakdown = Boolean(
    projectedOverview
    && (
      projectedOverview.allVehicleSegments.some((segment) => segment.isOther)
      || (projectedOverview.vehicleBreakdownTotalTypes ?? 0) > projectedOverview.allVehicleSegments.length
    ),
  );
  const fullOverviewQuery = useDashboardOverview(
    fiscalYear || undefined,
    undefined,
    isProjectedApiEnabled && fiscalYearReady && showFullBreakdown && overviewHasTruncatedBreakdown,
    true,
  );
  const shouldRunLegacy = fiscalYearReady && (
    !isProjectedApiEnabled || (!overviewQuery.isLoading && !overviewQuery.data)
  );

  const statsQuery = useDashboardStatistics(fiscalYear, shouldRunLegacy);
  const receiptsQuery = useReceipts({
    fiscalYear: fiscalYear || undefined,
    enabled: shouldRunLegacy,
  });
  const membersQuery = useMembers({ enabled: shouldRunLegacy });
  const blacklistQuery = useVehicleBlacklist({ enabled: shouldRunLegacy });
  const vehiclesQuery = useMemberVehicles(shouldRunLegacy);

  const memberCalculation = useMemo(
    () => (shouldRunLegacy
      ? calculateMembers(
          receiptsQuery.records,
          managedFiscalYears,
          fiscalYear,
          membersQuery.memberResources,
          blacklistQuery.records,
          vehiclesQuery.vehicles,
        )
      : { records: [], counts: { total: 0, active: 0, new: 0, inactive: 0, displaced: 0, blacklisted: 0, nonMemberBlacklisted: 0 } }),
    [
      blacklistQuery.records,
      fiscalYear,
      managedFiscalYears,
      membersQuery.memberResources,
      receiptsQuery.records,
      shouldRunLegacy,
      vehiclesQuery.vehicles,
    ],
  );

  const fiscalYearReceipts = useMemo(
    () => (shouldRunLegacy ? filterReceiptsByFiscalYear(receiptsQuery.records, fiscalYear) : []),
    [fiscalYear, receiptsQuery.records, shouldRunLegacy],
  );

  const legacyStatsResult = useMemo(
    () => resolveMemberStatisticsWithFallback(statsQuery.statistics, memberCalculation.counts),
    [memberCalculation.counts, statsQuery.statistics],
  );
  const statistics = projectedOverview?.statistics ?? legacyStatsResult.statistics;
  const isFallback = projectedOverview ? false : legacyStatsResult.isFallback;

  const legacyKpiMetrics = useMemo(
    () => buildDashboardKpiMetrics({
      statistics,
      blacklistedCount: memberCalculation.counts.blacklisted,
      fiscalYearReceipts,
    }),
    [fiscalYearReceipts, memberCalculation.counts.blacklisted, statistics],
  );

  const kpiMetrics: DashboardMetric[] = useMemo(
    () => (projectedOverview
      ? [
          { title: 'कुल सदस्य', value: projectedOverview.statistics.members, icon: 'members', href: '/dashboard/members' },
          { title: 'सक्रिय सदस्यहरू', value: projectedOverview.statistics.activeMembers, icon: 'activeMembers', href: '/dashboard/members' },
          { title: 'नयाँ सदस्यता', value: projectedOverview.statistics.newSubscriptions, icon: 'newSubscriptions', href: '/dashboard/members' },
          { title: 'निष्क्रिय सदस्यहरू', value: projectedOverview.statistics.inactiveMembers, icon: 'inactiveMembers', href: '/dashboard/members' },
          { title: 'विस्थापित सदस्यहरू', value: projectedOverview.statistics.displacedMembers, icon: 'displacedMembers', href: '/dashboard/members' },
          { title: 'कालोसूची सवारी', value: projectedOverview.blacklistedCount, icon: 'blacklistedMembers', href: '/dashboard/vehicle-blacklist' },
          { title: 'कुल आम्दानी', value: projectedOverview.totalIncome, icon: 'income', href: '/dashboard/income-report' },
          { title: 'भुक्तानी रसिद', value: projectedOverview.paidReceiptsCount, icon: 'vehicles', href: '/dashboard/receipts' },
        ]
      : legacyKpiMetrics),
    [legacyKpiMetrics, projectedOverview],
  );

  const legacyIncomeTrend = useMemo(
    () => buildIncomeTrendData(fiscalYearReceipts),
    [fiscalYearReceipts],
  );
  const incomeTrend = useMemo(
    () => (projectedOverview
      ? {
          points: projectedOverview.incomeTrend,
          totalIncome: projectedOverview.totalIncome,
          growthPct: projectedOverview.growthPct,
        }
      : legacyIncomeTrend),
    [legacyIncomeTrend, projectedOverview],
  );

  const legacyVehicleBreakdown = useMemo(
    () => buildVehicleBreakdownData(memberCalculation.records, vehiclesQuery.vehicles),
    [memberCalculation.records, vehiclesQuery.vehicles],
  );
  const vehicleBreakdown = projectedOverview?.vehicleBreakdown ?? legacyVehicleBreakdown;

  const legacyAllVehicleSegments = useMemo(
    () => buildAllVehicleTypeSegments(memberCalculation.records, vehiclesQuery.vehicles),
    [memberCalculation.records, vehiclesQuery.vehicles],
  );
  const allVehicleSegments = projectedOverview?.allVehicleSegments ?? legacyAllVehicleSegments;

  const legacyRecentBillings = useMemo(
    () => buildRecentBillingsData(fiscalYearReceipts, 6),
    [fiscalYearReceipts],
  );
  const recentBillings = projectedOverview?.recentBillings ?? legacyRecentBillings;

  const legacyFeeHeadSummary = useMemo(
    () => buildCollectionSummaryData(fiscalYearReceipts, 6),
    [fiscalYearReceipts],
  );
  const feeHeadSummary = projectedOverview?.feeHeadSummary ?? legacyFeeHeadSummary;

  const legacyPaymentMethodSummary = useMemo(
    () => buildPaymentMethodSummaryData(fiscalYearReceipts),
    [fiscalYearReceipts],
  );
  const paymentMethodSummary = projectedOverview?.paymentMethodSummary ?? legacyPaymentMethodSummary;

  const legacySystemActivities = useMemo(
    () => buildSystemActivityData({
      fiscalYearReceipts,
      inactiveCount: statistics.inactiveMembers,
      blacklistedCount: memberCalculation.counts.blacklisted,
      fiscalYear,
    }),
    [fiscalYear, fiscalYearReceipts, memberCalculation.counts.blacklisted, statistics.inactiveMembers],
  );
  const systemActivities = projectedOverview?.systemActivities ?? legacySystemActivities;

  const isAnyLoading = isProjectedApiEnabled
    ? (bootstrapLoading || !fiscalYearReady || (overviewQuery.isLoading && !overviewQuery.data))
    : (bootstrapLoading || !fiscalYearReady || (
        statsQuery.isLoading
        && !statsQuery.statistics
        && receiptsQuery.records.length === 0
        && membersQuery.memberResources.length === 0
      ));

  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing
    || overviewQuery.isFetching
    || statsQuery.isFetching
    || receiptsQuery.isFetching
    || membersQuery.isFetching;

  const handleRefreshAll = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      if (isProjectedApiEnabled && overviewQuery.data) {
        await Promise.allSettled([
          overviewQuery.refetch(),
          reloadFiscalYears(),
        ]);
        return;
      }
      await Promise.allSettled([
        statsQuery.reload(),
        receiptsQuery.reload(),
        membersQuery.reload(),
        blacklistQuery.reload(),
        vehiclesQuery.reload(),
        reloadFiscalYears(),
      ]);
    } finally {
      setIsManualRefreshing(false);
    }
  };

  return (
    <section className="space-y-5 pb-8">
      <header className="animate-dash-enter rounded-xl border border-border/80 bg-gradient-to-br from-primary/5 via-card to-muted/30 p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex rounded-full border border-primary/20 bg-primary/5 px-2.5 py-0.5 text-[11px] font-medium text-primary">
                सदस्यता शुल्क व्यवस्थापन प्रणाली
              </span>
              <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-[11px]">
                {roleLabel}
              </Badge>
              {isFallback && !isAnyLoading ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                  <Sparkles className="size-3" aria-hidden="true" />
                  सदस्य तथा बिलिङ अभिलेखबाट लाइभ गणना
                </span>
              ) : null}
            </div>
            <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight text-foreground">
              नमस्कार, {displayName}!
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              आर्थिक वर्ष {fiscalYear ? formatFiscalYearForDisplay(fiscalYear) : '—'} को सदस्यता, सङ्कलन र सवारी विवरणको समग्र अवस्था।
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              आर्थिक वर्ष
              <Select value={fiscalYear} onValueChange={setSelectedFiscalYearOverride}>
                <SelectTrigger aria-label="ड्यासबोर्डको आर्थिक वर्ष छान्नुहोस्" className="h-9 min-w-36 bg-card">
                  <SelectValue placeholder="आर्थिक वर्ष छान्नुहोस्" />
                </SelectTrigger>
                <SelectContent>
                  {fiscalYearOptions.map((year) => (
                    <SelectItem key={year} value={year}>{formatFiscalYearForDisplay(year)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-2 bg-card"
              onClick={() => void handleRefreshAll()}
              disabled={isRefreshing}
            >
              <RefreshCw className={`size-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              ताजा गर्नुहोस्
            </Button>
          </div>
        </div>
      </header>

      {isAnyLoading ? (
        <div role="status" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-24 animate-dash-shimmer rounded-xl border border-border/70 bg-muted/30" />
          ))}
        </div>
      ) : (
        <DashboardMetrics metrics={kpiMetrics} />
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)]">
        <div className="min-w-0 space-y-4">
          <div className="animate-dash-enter" style={{ '--dash-delay': '100ms' } as CSSProperties}>
            <IncomeTrendChart
              data={incomeTrend.points}
              fiscalYear={fiscalYear}
              totalIncome={incomeTrend.totalIncome}
              growthPct={incomeTrend.growthPct}
            />
          </div>
          <div className="animate-dash-enter" style={{ '--dash-delay': '170ms' } as CSSProperties}>
            <RecentBillingTable records={recentBillings} />
          </div>
          <div
            className="animate-dash-enter grid gap-4 md:grid-cols-2"
            style={{ '--dash-delay': '230ms' } as CSSProperties}
          >
            <CollectionSummary
              items={feeHeadSummary}
              title="शीर्षकअनुसार सङ्कलन"
              subtitle={`आर्थिक वर्ष ${fiscalYear ? formatFiscalYearForDisplay(fiscalYear) : ''}`}
              rightLabel="कुल हिस्सा"
            />
            <CollectionSummary
              items={paymentMethodSummary}
              title="भुक्तानी विधिअनुसार सङ्कलन"
              subtitle="नगद, बैंक तथा अनलाइन वितरण"
              rightLabel="कुल हिस्सा"
            />
          </div>
        </div>
        <div className="min-w-0 space-y-4">
          <div className="animate-dash-enter" style={{ '--dash-delay': '140ms' } as CSSProperties}>
            <VehicleBreakdown
              vehicles={vehicleBreakdown}
              allVehicles={fullOverviewQuery.data?.allVehicleSegments ?? allVehicleSegments}
              totalTypesCount={projectedOverview?.vehicleBreakdownTotalTypes}
              hasMoreTypes={overviewHasTruncatedBreakdown}
              isLoadingFullList={fullOverviewQuery.isFetching}
              onExpandedChange={setShowFullBreakdown}
            />
          </div>
          <div className="animate-dash-enter" style={{ '--dash-delay': '200ms' } as CSSProperties}>
            <QuickActions actions={dashboardData.quickActions} />
          </div>
          <div className="animate-dash-enter" style={{ '--dash-delay': '260ms' } as CSSProperties}>
            <SystemActivity activities={systemActivities} />
          </div>
        </div>
      </div>
    </section>
  );
}
