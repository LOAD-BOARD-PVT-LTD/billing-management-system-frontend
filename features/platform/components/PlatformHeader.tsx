'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowUpRight,
  Bell,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import { useOrganization } from '@/contexts/organization-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { useAuditTrail } from '@/features/audit/hooks/useAuditLogs';
import { usePermissions } from '@/features/permissions';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { PLATFORM_BREADCRUMB_LABELS } from '@/features/platform/model/navigation';
import { deriveActivityTimeline } from '@/features/platform/utils/derive-platform-tenants';
import { Role } from '@/types/auth';

interface PlatformHeaderProps {
  onOpenMobileNavigation: () => void;
}

function formatEventTime(value: string): string {
  if (!value) return 'Recently';
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(parsed));
}

export function PlatformHeader({ onOpenMobileNavigation }: PlatformHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, hasRole, logout } = useAuth();
  const { organization } = useOrganization();
  const {
    tenantId,
    sanghBranch,
    availableTenants,
    setActiveSanghBranch,
  } = useTenantContext();
  const { can } = usePermissions();
  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';
  const canReadAudit = isSuperAdmin && can('AuditTrailResource', 'READ');
  const { data: auditTrail, isLoading: isLoadingEvents } = useAuditTrail(5, 0, canReadAudit);
  const [search, setSearch] = useState('');

  const recentEvents = useMemo(
    () => deriveActivityTimeline(auditTrail?.items ?? []),
    [auditTrail?.items],
  );

  const breadcrumbs = useMemo(() => {
    const segments = pathname.split('/').filter(Boolean);
    const platformIndex = segments.indexOf('platform');
    const fullSubpath = `/${segments.slice(platformIndex).join('/')}`;
    const shortSubpath = `/${segments.slice(platformIndex, platformIndex + 2).join('/')}`;
    const label = PLATFORM_BREADCRUMB_LABELS[fullSubpath]
      ?? PLATFORM_BREADCRUMB_LABELS[shortSubpath]
      ?? segments.at(-1)?.replaceAll('-', ' ')
      ?? 'Dashboard';
    return ['Platform', label];
  }, [pathname]);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = search.trim();
    router.push(
      query
        ? `/platform/organizations?search=${encodeURIComponent(query)}`
        : '/platform/organizations',
    );
  };

  const initials = (user?.name || user?.email || 'PA')
    .split(/[\s@._-]+/u)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border/80 bg-white/95 px-3 backdrop-blur sm:px-5">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        aria-label="Open platform navigation"
        onClick={onOpenMobileNavigation}
      >
        <Menu className="h-4 w-4" aria-hidden="true" />
      </Button>

      <nav aria-label="Breadcrumb" className="hidden min-w-36 items-center gap-1.5 text-xs sm:flex">
        <span className="text-muted-foreground">{breadcrumbs[0]}</span>
        <ChevronRight className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
        <span className="truncate font-semibold capitalize text-foreground">{breadcrumbs[1]}</span>
      </nav>

      {availableTenants.length > 0 || sanghBranch || tenantId ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="xs"
              aria-label="Switch active Sangh tenant"
              className="hidden max-w-64 gap-1.5 border-[#EA5A29]/30 bg-[#FFF6F0] text-[#111215] hover:bg-[#FFF6F0]/90 md:inline-flex"
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#EA5A29]" />
              <TenantLogoAvatar
                logoUrl={organization.logoUrl}
                name={sanghBranch || tenantId || availableTenants[0]}
                size="xs"
                tone="light"
                className={organization.logoUrl ? '' : 'border-0 bg-transparent'}
              />
              <span className="truncate text-[11px] font-semibold">
                {sanghBranch || tenantId || availableTenants[0]}
              </span>
              <ChevronsUpDown className="h-3 w-3 shrink-0 text-neutral-500" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Active Sangh Context (X-Tenant-Id)
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {availableTenants.map((tenant) => {
              const isSelected = sanghBranch?.trim().toLocaleLowerCase() === tenant.toLocaleLowerCase();
              return (
                <DropdownMenuItem
                  key={tenant}
                  onSelect={() => setActiveSanghBranch(tenant)}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{tenant}</span>
                  {isSelected ? <Check className="h-3.5 w-3.5 shrink-0 text-[#EA5A29]" aria-hidden="true" /> : null}
                </DropdownMenuItem>
              );
            })}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => router.push('/platform/organizations/onboard')} className="text-xs font-medium text-[#EA5A29]">
              Onboard New Sangh Tenant →
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}

      <form onSubmit={submitSearch} role="search" className="relative min-w-0 flex-1 sm:ml-auto sm:max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search organizations, PAN, contact..."
          aria-label="Search platform organizations"
          className="h-8 rounded-full border-border/70 bg-slate-100/80 pl-9 text-xs focus-visible:bg-white"
        />
      </form>

      <Button asChild type="button" variant="outline" size="xs" className="hidden gap-1 sm:inline-flex">
        <Link href="/dashboard">
          <span>Open Billing App</span>
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="relative"
            aria-label="Recent audit notifications"
            title="Recent audit notifications"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {recentEvents.length > 0 ? (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#EA5A29]" />
            ) : null}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel className="flex items-center justify-between">
            <span>Recent Audit Activity</span>
            <span className="text-[10px] font-normal text-muted-foreground">Live feed</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {isLoadingEvents ? (
            <div className="px-3 py-4 text-xs text-muted-foreground">Loading activity...</div>
          ) : recentEvents.length === 0 ? (
            <div className="px-3 py-4 text-xs text-muted-foreground">No recent audit events recorded.</div>
          ) : (
            recentEvents.map((item) => (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => router.push('/platform/audit-logs')}
                className="flex flex-col items-start gap-0.5 py-2"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    {item.action} · {item.resourceName}
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {formatEventTime(item.timestamp)}
                  </span>
                </div>
                <span className="w-full truncate text-[11px] text-muted-foreground">
                  {item.actor} — {item.summary}
                </span>
              </DropdownMenuItem>
            ))
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => router.push('/platform/audit-logs')} className="justify-center text-xs font-medium text-[#EA5A29]">
            View all audit logs
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button asChild type="button" variant="ghost" size="icon-sm" aria-label="Platform settings & help">
        <Link href="/platform/settings" title="Platform settings">
          <CircleHelp className="h-4 w-4" aria-hidden="true" />
        </Link>
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" className="h-9 gap-2 px-1.5">
            <Avatar className="h-7 w-7">
              <AvatarFallback className="bg-[#111215] text-[10px] font-semibold text-[#EA5A29]">
                {initials}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-36 text-left sm:block">
              <span className="block truncate text-xs font-medium">{user?.name || user?.email || 'Administrator'}</span>
              <span className="block truncate text-[10px] text-muted-foreground">{user?.role ?? 'User'}</span>
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="space-y-0.5">
            <span className="block truncate text-xs font-medium">{user?.email ?? 'Authenticated session'}</span>
            {tenantId ? (
              <span className="flex items-center gap-1 text-[10px] font-normal text-muted-foreground">
                <ShieldCheck className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                Tenant: {tenantId}
              </span>
            ) : null}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => router.push('/dashboard')}>
            Switch to Billing App
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => router.push('/platform/roles')}>
            Role Permissions
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void Promise.resolve(logout()).then(() => router.replace('/platform/login'))}>
            <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
