'use client';

import type { ReactNode } from 'react';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Building2, Languages } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';

import { Breadcrumbs } from '@/components/common/layout/Breadcrumbs';
import { GlobalSearch } from '@/components/common/GlobalSearch';
import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { NepaliDateDisplay } from '@/components/common/NepaliDateDisplay';
import { SidebarNav } from '@/components/common/layout/SidebarNav';
import { Button } from '@/components/ui/button';
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/contexts/auth-context';
import { useFontasyHimali } from '@/contexts/fontasy-himali-context';
import { useOrganization } from '@/contexts/organization-context';
import { RoutePermissionGuard } from '@/features/permissions';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { useTranslations } from '@/utils/translations';

function DashboardHeader() {
  const { state } = useSidebar();
  const { t } = useTranslations();
  const { enabled, setEnabled } = useFontasyHimali();
  const { organization } = useOrganization();
  const isCollapsed = state === 'collapsed';
  const tenantDisplayName = organization.nameNepali?.trim() || '';

  return (
    <header className="sticky top-0 z-40 flex h-auto min-h-16 shrink-0 items-center gap-3 border-b border-border bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      {!isCollapsed && (
        <Tooltip>
          <TooltipTrigger asChild>
            <SidebarTrigger className="-ml-1" />
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">
            {t('navigation.toggleSidebar')}
          </TooltipContent>
        </Tooltip>
      )}
      <div className="flex w-full flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:gap-4 md:py-0">
        <div className="min-w-0 flex-1">
          <Breadcrumbs />
        </div>
        <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:gap-4">
          {tenantDisplayName ? (
            <div
              data-testid="header-tenant-branding"
              title={organization.officeAddress ? `${tenantDisplayName} · ${organization.officeAddress}` : tenantDisplayName}
              className="hidden max-w-64 shrink-0 items-center gap-2 rounded-full border border-border/80 bg-muted/40 px-2.5 py-1 text-xs text-foreground md:inline-flex"
            >
              {organization.logoUrl ? (
                <TenantLogoAvatar
                  logoUrl={organization.logoUrl}
                  name={tenantDisplayName}
                  size="xs"
                  tone="light"
                />
              ) : (
                <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
              )}
              <span className="truncate font-semibold">{tenantDisplayName}</span>
            </div>
          ) : null}
          <div className="w-full md:max-w-md">
            <GlobalSearch />
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={enabled ? 'secondary' : 'outline'}
                size="sm"
                className="shrink-0 gap-2"
                aria-pressed={enabled}
                aria-label={`फन्टासी हिमाली TT नेपाली टाइपिङ ${enabled ? 'चालू' : 'बन्द'}`}
                onClick={() => setEnabled(!enabled)}
              >
                <Languages className="h-4 w-4" aria-hidden="true" />
                <span>नेपाली टाइपिङ</span>
                <span className="text-xs text-muted-foreground">{enabled ? 'चालू' : 'बन्द'}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              फन्टासी हिमाली TT नेपाली टाइपिङ चालू/बन्द गर्नुहोस्
            </TooltipContent>
          </Tooltip>
          <div className="hidden sm:block">
            <NepaliDateDisplay />
          </div>
        </div>
      </div>
    </header>
  );
}

export function DashboardShell({
  children,
  mainEnterClassName = 'animate-dash-enter motion-reduce:animate-none',
}: {
  children: ReactNode;
  mainEnterClassName?: string;
}) {
  const { isAuthenticated, isLoading, authReady } = useAuth();
  const { t } = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const [isBillingNewHeaderHidden, setIsBillingNewHeaderHidden] = useState(false);
  const isBillingHeaderToggleRoute = pathname === '/dashboard/billing-new';
  const isReportRoute = pathname.startsWith('/dashboard/income-report')
    || pathname.startsWith('/dashboard/mahasang-report')
    || pathname.startsWith('/dashboard/member-transaction-report');
  const isFullWidthRoute = isBillingHeaderToggleRoute || isReportRoute;

  const scrollStorageKey = useMemo(() => `scroll:${pathname}`, [pathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.history.scrollRestoration = 'manual';
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.sessionStorage.getItem(scrollStorageKey);
      const y = saved ? Number(saved) : 0;
      if (!Number.isFinite(y) || y <= 0) return;
      requestAnimationFrame(() => window.scrollTo({ top: y, left: 0, behavior: 'auto' }));
    } catch {}
  }, [scrollStorageKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;

    const save = () => {
      try {
        window.sessionStorage.setItem(scrollStorageKey, String(window.scrollY || 0));
      } catch {}
    };

    const onScroll = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(save);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
      save();
    };
  }, [scrollStorageKey]);

  useEffect(() => {
    if (!authReady || isLoading) return;
    if (!isAuthenticated) {
      router.replace('/login');
    }
  }, [authReady, isAuthenticated, isLoading, router]);

  useEffect(() => {
    const handleHeaderVisibilityChange = (event: Event) => {
      const detail = (event as CustomEvent<{ hidden?: boolean }>).detail;
      setIsBillingNewHeaderHidden(Boolean(detail?.hidden));
    };

    window.addEventListener('billing-new-header-visibility-change', handleHeaderVisibilityChange);
    return () => {
      window.removeEventListener('billing-new-header-visibility-change', handleHeaderVisibilityChange);
    };
  }, []);

  const isSessionLoading = !authReady || isLoading;

  if (!isSessionLoading && !isAuthenticated) {
    return (
      <LoadingSpinner
        fullScreen
        size="lg"
        label={t('system.loading')}
        description={t('system.loadingSubtitle')}
      />
    );
  }

  return (
    <SidebarProvider>
      <SidebarNav />
      <SidebarInset>
        {isSessionLoading ? (
          <div className="flex min-h-[60vh] flex-1 items-center justify-center p-6">
            <LoadingSpinner
              size="lg"
              label={t('system.loading')}
              description={t('system.loadingSubtitle')}
            />
          </div>
        ) : (
          <>
            {!(isBillingHeaderToggleRoute && isBillingNewHeaderHidden) && <DashboardHeader />}
            <Suspense
              fallback={(
                <div className="flex min-h-[60vh] flex-1 items-center justify-center p-6">
                  <LoadingSpinner
                    size="lg"
                    label={t('system.loading')}
                    description={t('system.loadingSubtitle')}
                  />
                </div>
              )}
            >
              <main
                key={pathname}
                className={`${isFullWidthRoute ? 'flex-1 p-2 lg:p-3' : 'flex-1 p-4 lg:p-6'} ${mainEnterClassName}`}
              >
                <div className={isFullWidthRoute ? 'w-full' : 'mx-auto max-w-7xl'}>
                  <RoutePermissionGuard pathname={pathname}>
                    {children}
                  </RoutePermissionGuard>
                </div>
              </main>
            </Suspense>
          </>
        )}
      </SidebarInset>
    </SidebarProvider>
  );
}
