'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, Check, ChevronsUpDown, X } from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useOrganization } from '@/contexts/organization-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { canAccessRoute, usePermissions } from '@/features/permissions';
import { LodbodBrandLogo } from '@/features/platform/components/LodbodBrandLogo';
import { TenantLogoAvatar } from '@/features/platform/components/TenantLogoAvatar';
import { PLATFORM_NAVIGATION } from '@/features/platform/model/navigation';
import { cn } from '@/utils/cn';

interface PlatformSidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
}

export function PlatformSidebar({
  collapsed,
  mobileOpen,
  onToggleCollapsed,
  onCloseMobile,
}: PlatformSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { organization } = useOrganization();
  const {
    sanghBranch,
    availableTenants,
    canSelectAllBranches,
    setActiveSanghBranch,
    isLoadingBranches,
  } = useTenantContext();
  const { permissions } = usePermissions();

  const activeTenantLabel = sanghBranch?.trim() || availableTenants[0] || 'Select Sangh Tenant';

  const visibleNavigation = useMemo(() => {
    if (!permissions.loaded || permissions.status !== 'ACTIVE') {
      return PLATFORM_NAVIGATION;
    }
    return PLATFORM_NAVIGATION
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => (
          item.href === '/platform/dashboard' || canAccessRoute(item.href, permissions)
        )),
      }))
      .filter((group) => group.items.length > 0);
  }, [permissions]);

  const platformBrandLabel = organization.nameEnglish?.trim() || 'Control Plane';

  return (
    <>
      {mobileOpen ? (
        <button
          type="button"
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px] lg:hidden"
          aria-label="Close platform navigation"
          onClick={onCloseMobile}
        />
      ) : null}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-white/10 bg-[#0B0B0D] text-white transition-[width,transform] duration-200 lg:sticky lg:top-0 lg:z-20 lg:h-screen lg:translate-x-0',
          collapsed && 'lg:w-[4.5rem]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
        aria-label="Platform navigation"
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <Link href="/platform/dashboard" className="min-w-0" onClick={onCloseMobile}>
            <LodbodBrandLogo variant="dark" compact={collapsed} subtitle={platformBrandLabel} />
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-neutral-300 hover:bg-white/10 hover:text-white lg:hidden"
            aria-label="Close navigation"
            onClick={onCloseMobile}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="border-b border-white/10 p-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                className={cn(
                  'h-10 w-full justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 text-left text-xs text-neutral-100 hover:bg-white/10 hover:text-white',
                  collapsed && 'justify-center px-0',
                )}
                aria-label="Sangh tenant switcher"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <TenantLogoAvatar
                    logoUrl={organization.logoUrl}
                    name={activeTenantLabel}
                    size="sm"
                    tone="dark"
                    className="h-6 w-6 rounded-md"
                  />
                  {!collapsed ? <span className="truncate font-medium">{activeTenantLabel}</span> : null}
                </span>
                {!collapsed ? <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-neutral-400" aria-hidden="true" /> : null}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuLabel className="flex items-center justify-between text-[11px] uppercase tracking-wider text-muted-foreground">
                <span>Sangh Tenants ({availableTenants.length})</span>
                {canSelectAllBranches ? (
                  <span className="rounded bg-[#FFF6F0] px-1.5 py-0.5 text-[9px] font-semibold text-[#EA5A29]">
                    SuperAdmin
                  </span>
                ) : null}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {isLoadingBranches && availableTenants.length === 0 ? (
                <div className="px-2 py-2 text-xs text-muted-foreground">Loading Sangh tenants...</div>
              ) : availableTenants.length === 0 ? (
                <div className="px-2 py-2 text-xs text-muted-foreground">No Sangh tenants assigned.</div>
              ) : (
                availableTenants.map((tenant) => {
                  const isSelected = sanghBranch?.trim().toLocaleLowerCase() === tenant.toLocaleLowerCase();
                  return (
                    <DropdownMenuItem
                      key={tenant}
                      onSelect={() => {
                        setActiveSanghBranch(tenant);
                        onCloseMobile();
                      }}
                    >
                      <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className={cn(
                              'h-2 w-2 shrink-0 rounded-full',
                              isSelected ? 'bg-[#EA5A29]' : 'bg-emerald-500',
                            )}
                          />
                          <span className="truncate">{tenant}</span>
                        </span>
                        {isSelected ? <Check className="h-3.5 w-3.5 shrink-0 text-[#EA5A29]" aria-hidden="true" /> : null}
                      </span>
                    </DropdownMenuItem>
                  );
                })
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() => {
                  router.push('/platform/organizations');
                  onCloseMobile();
                }}
                className="justify-between text-xs font-medium text-[#EA5A29]"
              >
                <span>Manage All Tenants</span>
                <span className="font-mono text-[10px]">→</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {!collapsed ? (
            <p className="mt-1.5 px-1 text-[10px] text-neutral-400">
              {availableTenants.length} {availableTenants.length === 1 ? 'Sangh tenant' : 'Sangh tenants'} · X-Tenant-Id
            </p>
          ) : null}
        </div>

        <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-4">
          {visibleNavigation.map((group) => (
            <div key={group.label}>
              {!collapsed ? (
                <h2 className="mb-1.5 px-3 text-[9px] font-semibold uppercase tracking-[0.16em] text-neutral-400">
                  {group.label}
                </h2>
              ) : null}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = item.href === '/platform/organizations'
                    ? pathname === '/platform/organizations'
                      || (pathname.startsWith('/platform/organizations/') && !pathname.startsWith('/platform/organizations/onboard'))
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        aria-current={active ? 'page' : undefined}
                        onClick={onCloseMobile}
                        className={cn(
                          'flex h-9 items-center gap-3 rounded-lg px-3 text-xs text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-white',
                          active && 'bg-[#EA5A29] font-medium text-white shadow-sm hover:bg-[#CE4522]',
                          collapsed && 'justify-center px-0',
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {!collapsed ? <span className="truncate">{item.label}</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="space-y-1.5 border-t border-white/10 p-2.5">
          <Link
            href="/dashboard"
            title={collapsed ? 'Back to Billing App' : undefined}
            onClick={onCloseMobile}
            className={cn(
              'flex h-9 items-center gap-2.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white',
              collapsed && 'justify-center px-0',
            )}
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed ? <span className="truncate">Back to Billing App</span> : null}
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="hidden w-full justify-center text-slate-400 hover:bg-white/10 hover:text-white lg:flex"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <ChevronsUpDown className="h-4 w-4 rotate-90" aria-hidden="true" />
            {!collapsed ? <span className="ml-2 text-xs">Collapse</span> : null}
          </Button>
        </div>
      </aside>
    </>
  );
}
