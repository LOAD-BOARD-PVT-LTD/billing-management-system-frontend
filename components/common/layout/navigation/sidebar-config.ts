import type { LucideIcon } from 'lucide-react';
import {
  AlertCircle,
  BarChart3,
  CalendarDays,
  Car,
  FileText,
  Building2,
  LayoutDashboard,
  PlusCircle,
  Receipt,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Vote,
} from 'lucide-react';

import { MAHASANGH_REPORT_MODE, resolveIncomeReportRoute } from '@/components/common/layout/navigation/income-report-route';
import type { PermissionRequirement } from '@/features/permissions/types/permission.types';
import {
  isAdminOrSuperAdminRole,
  isSuperAdminRole,
} from '@/features/permissions/utils/normalize-permissions';
import { USER_MENU_LINKS } from './user-menu-links';

type SidebarHref = `/${string}`;

export type NavItemConfig = {
  key: string;
  label?: string;
  href: SidebarHref;
  icon: LucideIcon;
  adminOnly?: boolean;
  superAdminOnly?: boolean;
  permission?: readonly PermissionRequirement[];
  shortcut?: string;
};

export function isSidebarNavItemActive(itemHref: SidebarHref, currentUrl: string): boolean {
  const itemUrl = new URL(itemHref, 'https://billing.example.test');
  const current = new URL(currentUrl, 'https://billing.example.test');
  if (itemUrl.pathname !== current.pathname) return false;

  if (itemUrl.pathname === '/dashboard/income-report') {
    const itemMode = resolveIncomeReportRoute(itemHref).reportMode;
    const currentMode = resolveIncomeReportRoute(currentUrl).reportMode;
    return (itemMode === MAHASANGH_REPORT_MODE) === (currentMode === MAHASANGH_REPORT_MODE);
  }

  return Array.from(itemUrl.searchParams).every(
    ([key, value]) => current.searchParams.get(key) === value,
  );
}

export const NAV_ITEMS: NavItemConfig[] = [
  {
    key: 'navigation.dashboard',
    href: '/dashboard',
    icon: LayoutDashboard,
    permission: [
      { resource: 'BillResource', action: 'READ' },
      { resource: 'MemberResource', action: 'READ' },
      { resource: 'ReportResource', action: 'READ' },
      { resource: 'SettingResource', action: 'READ' },
    ],
  },
  {
    key: 'navigation.billingNew',
    href: '/dashboard/billing-new',
    icon: PlusCircle,
    permission: [{ resource: 'BillResource', action: 'CREATE' }],
  },
  {
    key: 'navigation.receipts',
    href: '/dashboard/receipts',
    icon: Receipt,
    permission: [{ resource: 'BillResource', action: 'READ' }],
  },
  {
    key: 'navigation.members',
    href: '/dashboard/members',
    icon: Users,
    permission: [{ resource: 'MemberResource', action: 'READ' }],
  },
  {
    key: 'navigation.vehicleBlacklist',
    href: '/dashboard/vehicle-blacklist',
    icon: ShieldAlert,
    permission: [{ resource: 'VehicleResource', action: 'READ' }],
  },
  {
    key: 'navigation.vehicleInformation',
    label: 'सवारी जानकारी',
    href: '/dashboard/vehicle-information',
    icon: Car,
    superAdminOnly: true,
    permission: [
      { resource: 'VehicleResource', action: 'READ' },
      { resource: 'MemberResource', action: 'READ' },
    ],
  },
  {
    key: 'navigation.unpaidExpiry',
    href: '/dashboard/unpaid-list',
    icon: AlertCircle,
    permission: [
      { resource: 'BillResource', action: 'READ' },
      { resource: 'VehicleResource', action: 'READ' },
    ],
  },
  {
    key: 'navigation.tqmsMemberRegistry',
    href: '/dashboard/tqms-member-registry',
    icon: Car,
    permission: [{ resource: 'VehicleResource', action: 'READ' }],
  },
  {
    key: 'navigation.tqmsOwnerDirectory',
    href: '/dashboard/tqms-owner-directory',
    icon: Users,
    permission: [{ resource: 'VehicleResource', action: 'READ' }],
  },
  {
    key: 'navigation.billingEntities',
    href: '/dashboard/billing-entities',
    icon: SlidersHorizontal,
    adminOnly: true,
    permission: [{ resource: 'BillingEntityResource', action: 'READ' }],
  },
  {
    key: 'navigation.billingRules',
    href: '/dashboard/billing-rules',
    icon: FileText,
    adminOnly: true,
    permission: [{ resource: 'BillingRuleResource', action: 'READ' }],
  },
  {
    key: 'navigation.branches',
    href: '/dashboard/branches',
    icon: Building2,
    adminOnly: true,
    permission: [{ resource: 'BranchResource', action: 'READ' }],
  },
  {
    key: 'navigation.vehicleTypes',
    href: '/dashboard/vehicle-types',
    icon: Car,
    adminOnly: true,
    permission: [{ resource: 'VehicleCategoryResource', action: 'READ' }],
  },
  {
    key: 'navigation.elections',
    href: '/dashboard/elections',
    icon: CalendarDays,
    adminOnly: true,
    permission: [{ resource: 'MemberResource', action: 'UPDATE' }],
  },
  {
    key: 'navigation.voterList',
    href: '/dashboard/voters',
    icon: Vote,
    adminOnly: true,
    permission: [{ resource: 'MemberResource', action: 'UPDATE' }],
  },
  {
    key: 'navigation.users',
    href: '/dashboard/users',
    icon: Users,
    adminOnly: true,
    permission: [{ resource: 'UserResource', action: 'READ' }],
  },
];

export const REPORT_NAV_ITEMS: NavItemConfig[] = [
  {
    key: 'navigation.incomeReport',
    href: '/dashboard/income-report',
    icon: BarChart3,
    permission: [{ resource: 'ReportResource', action: 'READ' }],
  },
  {
    key: 'navigation.mahasanghReport',
    href: '/dashboard/mahasang-report',
    icon: BarChart3,
    permission: [{ resource: 'ReportResource', action: 'READ' }],
  },
  {
    key: 'navigation.memberTransactionReport',
    href: '/dashboard/member-transaction-report',
    icon: Receipt,
    permission: [{ resource: 'ReportResource', action: 'READ' }],
  },
  {
    key: 'navigation.titleWiseIncomeReport',
    href: '/dashboard/income-report/title-wise',
    icon: BarChart3,
    permission: [{ resource: 'ReportResource', action: 'READ' }],
  },
  {
    key: 'navigation.vehicleSpecificReport',
    href: '/dashboard/income-report/vehicle-specific',
    icon: BarChart3,
    permission: [{ resource: 'ReportResource', action: 'READ' }],
  },
];

export const QUICK_ACTIONS: NavItemConfig[] = [];

export function buildPrimaryNav(
  t: (key: string) => string,
  isAdmin: boolean,
  isSuperAdmin = false,
) {
  const isRoleAllowed = (item: NavItemConfig) => !item.superAdminOnly || isSuperAdmin;
  const mapItem = (item: NavItemConfig) => ({
    key: item.key,
    href: item.href,
    icon: item.icon,
    label: item.label ?? t(item.key),
  });

  return {
    main: NAV_ITEMS.filter((item) => !item.adminOnly && isRoleAllowed(item)).map(mapItem),
    reports: REPORT_NAV_ITEMS.filter((item) => (!item.adminOnly || isAdmin) && isRoleAllowed(item)).map(mapItem),
    admin: isAdmin ? NAV_ITEMS.filter((item) => item.adminOnly && isRoleAllowed(item)).map(mapItem) : [],
  };
}

export function buildPermissionNav(
  t: (key: string) => string,
  canAny: (requirements: readonly PermissionRequirement[]) => boolean,
  options?: { hideAdminSection?: boolean; role?: string | null; isSuperAdmin?: boolean },
) {
  const isSuperAdmin = Boolean(options?.isSuperAdmin || isSuperAdminRole(options?.role));
  const isPermitted = (item: NavItemConfig) => Boolean(
    (!item.superAdminOnly || isSuperAdmin) && item.permission && canAny(item.permission),
  );
  const hideAdminSection = Boolean(
    options?.hideAdminSection
    || (options?.role !== undefined && options?.role !== null && !isAdminOrSuperAdminRole(options.role)),
  );
  const mapItem = (item: NavItemConfig) => ({
    key: item.key,
    href: item.href,
    icon: item.icon,
    label: item.label ?? t(item.key),
  });

  return {
    main: NAV_ITEMS.filter((item) => !item.adminOnly && isPermitted(item)).map(mapItem),
    reports: REPORT_NAV_ITEMS.filter(isPermitted).map(mapItem),
    admin: hideAdminSection
      ? []
      : NAV_ITEMS.filter((item) => item.adminOnly && isPermitted(item)).map(mapItem),
  };
}

export function buildQuickActions(t: (key: string) => string, isAdmin: boolean) {
  return QUICK_ACTIONS.filter((item) => !item.adminOnly || isAdmin).map((item) => ({
    href: item.href,
    icon: item.icon,
    label: t(item.key),
    shortcut: item.shortcut ? t(item.shortcut) : undefined,
  }));
}

export function canAccessDashboardPath(
  pathname: string,
  isAdmin: boolean,
  isSuperAdmin = false,
): boolean {
  const superAdminOnlyPaths = [...NAV_ITEMS, ...REPORT_NAV_ITEMS]
    .filter((item) => item.superAdminOnly)
    .map((item) => item.href.split('?')[0]);

  if (
    !isSuperAdmin
    && superAdminOnlyPaths.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`),
    )
  ) {
    return false;
  }

  if (isAdmin || isSuperAdmin) return true;

  const adminOnlyPaths = [...NAV_ITEMS, ...REPORT_NAV_ITEMS]
    .filter((item) => item.adminOnly)
    .map((item) => item.href.split('?')[0])
    .concat(USER_MENU_LINKS.filter((item) => item.adminOnly).map((item) => item.href))
    .concat(['/dashboard/notifications']);

  return !adminOnlyPaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}
