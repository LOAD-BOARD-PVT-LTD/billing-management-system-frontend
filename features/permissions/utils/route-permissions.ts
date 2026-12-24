import {
  isAdminOrSuperAdminRole,
  isSuperAdminRole,
} from '@/features/permissions/utils/normalize-permissions';
import { canAny, evaluatePermission } from '@/features/permissions/utils/permission-helpers';
import type {
  NormalizedPermissions,
  RoutePermissionRule,
} from '@/features/permissions/types/permission.types';

export const SUPER_ADMIN_ONLY_DASHBOARD_ROUTES: readonly string[] = [
  '/dashboard/vehicle-information',
];

export const ADMIN_ONLY_DASHBOARD_ROUTES: readonly string[] = [
  '/dashboard/billing-entities',
  '/dashboard/billing-rules',
  '/dashboard/branches',
  '/dashboard/vehicle-types',
  '/dashboard/elections',
  '/dashboard/voters',
  '/dashboard/users',
  '/dashboard/notifications',
  '/dashboard/settings',
];

export const ROUTE_PERMISSION_RULES: readonly RoutePermissionRule[] = [
  {
    path: '/dashboard/billing-new',
    match: 'prefix',
    anyOf: [{ resource: 'BillResource', action: 'CREATE' }],
    label: 'नयाँ बिलिङ',
  },
  {
    path: '/dashboard/receipts',
    match: 'prefix',
    anyOf: [{ resource: 'BillResource', action: 'READ' }],
    label: 'रसिदहरू',
  },
  {
    path: '/dashboard/members',
    match: 'prefix',
    anyOf: [{ resource: 'MemberResource', action: 'READ' }],
    label: 'सदस्य सूची',
  },
  {
    path: '/dashboard/vehicle-blacklist',
    match: 'prefix',
    anyOf: [{ resource: 'VehicleResource', action: 'READ' }],
    label: 'सवारी कालोसूची',
  },
  {
    path: '/dashboard/vehicle-information',
    match: 'prefix',
    anyOf: [
      { resource: 'VehicleResource', action: 'READ' },
      { resource: 'MemberResource', action: 'READ' },
    ],
    label: 'सवारी जानकारी',
  },
  {
    path: '/dashboard/unpaid-list',
    match: 'prefix',
    anyOf: [
      { resource: 'BillResource', action: 'READ' },
      { resource: 'VehicleResource', action: 'READ' },
    ],
    label: 'बक्यौता / म्याद सूची',
  },
  {
    path: '/dashboard/tqms-member-registry',
    match: 'prefix',
    anyOf: [{ resource: 'VehicleResource', action: 'READ' }],
    label: 'TQMS सदस्य सूची',
  },
  {
    path: '/dashboard/tqms-owner-directory',
    match: 'prefix',
    anyOf: [{ resource: 'VehicleResource', action: 'READ' }],
    label: 'सवारी धनी विवरण',
  },
  {
    path: '/dashboard/income-report',
    match: 'prefix',
    anyOf: [{ resource: 'ReportResource', action: 'READ' }],
    label: 'आम्दानी रिपोर्ट',
  },
  {
    path: '/dashboard/mahasang-report',
    match: 'prefix',
    anyOf: [{ resource: 'ReportResource', action: 'READ' }],
    label: 'महासंघ रिपोर्ट',
  },
  {
    path: '/dashboard/member-transaction-report',
    match: 'prefix',
    anyOf: [{ resource: 'ReportResource', action: 'READ' }],
    label: 'सदस्यता तथा कारोबार रिपोर्ट',
  },
  {
    path: '/dashboard/billing-entities',
    match: 'prefix',
    anyOf: [{ resource: 'BillingEntityResource', action: 'READ' }],
    label: 'Billing Entities',
  },
  {
    path: '/dashboard/billing-rules',
    match: 'prefix',
    anyOf: [{ resource: 'BillingRuleResource', action: 'READ' }],
    label: 'बिलिङ नियम',
  },
  {
    path: '/dashboard/branches',
    match: 'prefix',
    anyOf: [{ resource: 'BranchResource', action: 'READ' }],
    label: 'शाखा व्यवस्थापन',
  },
  {
    path: '/dashboard/vehicle-types',
    match: 'prefix',
    anyOf: [{ resource: 'VehicleCategoryResource', action: 'READ' }],
    label: 'वाहन प्रकार व्यवस्थापन',
  },
  {
    path: '/dashboard/elections',
    match: 'prefix',
    anyOf: [{ resource: 'MemberResource', action: 'UPDATE' }],
    label: 'निर्वाचन व्यवस्थापन',
  },
  {
    path: '/dashboard/voters',
    match: 'prefix',
    anyOf: [{ resource: 'MemberResource', action: 'UPDATE' }],
    label: 'मतदाता सूची',
  },
  {
    path: '/dashboard/users',
    match: 'prefix',
    anyOf: [{ resource: 'UserResource', action: 'READ' }],
    label: 'प्रयोगकर्ता व्यवस्थापन',
  },
  {
    path: '/dashboard/notifications',
    match: 'prefix',
    anyOf: [{ resource: 'SettingResource', action: 'UPDATE' }],
    label: 'सूचना तथा SMS सेटिङ्स',
  },
  {
    path: '/dashboard/settings',
    match: 'prefix',
    anyOf: [{ resource: 'SettingResource', action: 'READ' }],
    label: 'एडमिन सेटिङ्स',
  },
  {
    path: '/dashboard',
    match: 'exact',
    anyOf: [
      { resource: 'BillResource', action: 'READ' },
      { resource: 'MemberResource', action: 'READ' },
      { resource: 'ReportResource', action: 'READ' },
      { resource: 'SettingResource', action: 'READ' },
    ],
    label: 'ड्यासबोर्ड',
  },
  {
    path: '/platform/roles',
    match: 'prefix',
    anyOf: [{ resource: 'PermissionResource', action: 'READ' }],
    label: 'Platform Roles',
  },
  {
    path: '/platform/audit-logs',
    match: 'prefix',
    anyOf: [
      { resource: 'AuditTrailResource', action: 'READ' },
      { resource: 'ActionLogsResource', action: 'READ' },
    ],
    label: 'Platform Audit Logs',
  },
  {
    path: '/platform/system/activity',
    match: 'prefix',
    anyOf: [
      { resource: 'AuditTrailResource', action: 'READ' },
      { resource: 'ActionLogsResource', action: 'READ' },
    ],
    label: 'Platform Activity Logs',
  },
  {
    path: '/platform/organizations',
    match: 'prefix',
    anyOf: [
      { resource: 'PermissionResource', action: 'MANAGE' },
      { resource: 'SettingResource', action: 'MANAGE' },
    ],
    label: 'Platform Organizations',
  },
  {
    path: '/platform',
    match: 'prefix',
    anyOf: [
      { resource: 'PermissionResource', action: 'MANAGE' },
      { resource: 'SettingResource', action: 'MANAGE' },
    ],
    label: 'Platform Administration',
  },
];

function normalizePathname(rawPathname: string): string {
  const withoutQuery = rawPathname.split(/[?#]/u)[0] ?? '/';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || '/';
}

export function resolveRoutePermissionRule(pathname: string): RoutePermissionRule | null {
  const normalized = normalizePathname(pathname);
  for (const rule of ROUTE_PERMISSION_RULES) {
    if (rule.match === 'exact' && normalized === rule.path) {
      return rule;
    }
    if (
      rule.match === 'prefix'
      && (normalized === rule.path || normalized.startsWith(`${rule.path}/`))
    ) {
      return rule;
    }
  }
  return null;
}

export function isSuperAdminOnlyDashboardPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return SUPER_ADMIN_ONLY_DASHBOARD_ROUTES.some(
    (path) => normalized === path || normalized.startsWith(`${path}/`),
  );
}

export function isAdminOnlyDashboardPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return ADMIN_ONLY_DASHBOARD_ROUTES.some(
    (path) => normalized === path || normalized.startsWith(`${path}/`),
  );
}

export function canAccessRoute(
  pathname: string,
  permissions: NormalizedPermissions | null | undefined,
): boolean {
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return false;
  }

  const normalized = normalizePathname(pathname);
  if (isSuperAdminOnlyDashboardPath(normalized) && !isSuperAdminRole(permissions.role)) {
    return false;
  }
  if (isAdminOnlyDashboardPath(normalized) && !isAdminOrSuperAdminRole(permissions.role)) {
    return false;
  }

  const rule = resolveRoutePermissionRule(normalized);
  if (!rule) {
    return evaluatePermission(permissions, { resource: '*', action: '*' });
  }

  return canAny(permissions, rule.anyOf);
}
