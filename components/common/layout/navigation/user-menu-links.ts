import type { PermissionRequirement } from '@/features/permissions/types/permission.types';

type SidebarHref = `/${string}`;

export type UserMenuLinkKey = 'profile' | 'systemAdmin';

export type UserMenuLink = {
  key: UserMenuLinkKey;
  href: SidebarHref;
  adminOnly?: boolean;
  permission?: readonly PermissionRequirement[];
};

export const USER_MENU_LINKS: UserMenuLink[] = [
  { key: 'profile', href: '/dashboard/profile' },
  {
    key: 'systemAdmin',
    href: '/dashboard/settings',
    adminOnly: true,
    permission: [{ resource: 'SettingResource', action: 'READ' }],
  },
];

export function getUserMenuLinks(isAdmin: boolean): UserMenuLink[] {
  return USER_MENU_LINKS.filter((link) => !link.adminOnly || isAdmin);
}

export function getPermissionUserMenuLinks(
  canAny: (requirements: readonly PermissionRequirement[]) => boolean,
): UserMenuLink[] {
  return USER_MENU_LINKS.filter((link) => !link.permission || canAny(link.permission));
}
