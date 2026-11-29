import type { SortDirection } from '@/components/data-tables/DataTableColumnHeader';
import type { UserRecord } from '../types/user.types';

export type UserSortKey = 'name' | 'email' | 'branch' | 'role' | 'status' | 'lastLogin';
export type UserStatusFilter = 'all' | 'active' | 'inactive';

export interface UserManagementStats {
  total: number;
  active: number;
  inactive: number;
  admins: number;
  standardUsers: number;
  thirdRoleCount: number;
  thirdRoleLabel: string;
}

export interface UserFilterCriteria {
  search: string;
  role: string;
  status: UserStatusFilter;
  branch: string;
}

function normalizedText(value: string | null | undefined): string {
  return (value ?? '').trim().toLocaleLowerCase();
}

export function isUserActiveStatus(status: string | null | undefined): boolean {
  return normalizedText(status) === 'active';
}

export function computeUserStats(users: readonly UserRecord[]): UserManagementStats {
  let active = 0;
  let inactive = 0;
  let admins = 0;
  let standardUsers = 0;
  let operators = 0;
  let viewers = 0;
  let otherRoles = 0;

  for (const user of users) {
    const status = normalizedText(user.status);
    if (status === 'active') active += 1;
    else if (status === 'inactive') inactive += 1;

    const role = normalizedText(user.role);
    if (role === 'admin') admins += 1;
    else if (role === 'user') standardUsers += 1;
    else if (role === 'operator') operators += 1;
    else if (role === 'viewer') viewers += 1;
    else if (role) otherRoles += 1;
  }

  const thirdRoleCount = operators + viewers + otherRoles;
  const thirdRoleLabel = viewers > 0 && operators === 0
    ? 'Viewer प्रयोगकर्ता'
    : 'Operator प्रयोगकर्ता';

  return {
    total: users.length,
    active,
    inactive,
    admins,
    standardUsers,
    thirdRoleCount,
    thirdRoleLabel,
  };
}

function parseTypedSearch(search: string) {
  const roleTokens: string[] = [];
  const statusTokens: string[] = [];
  const branchTokens: string[] = [];
  const freeTerms: string[] = [];

  for (const rawToken of search.trim().split(/\s+/u)) {
    if (!rawToken) continue;
    const match = /^(role|status|branch):(.*)$/iu.exec(rawToken);
    if (!match) {
      freeTerms.push(rawToken.toLocaleLowerCase());
      continue;
    }
    const key = match[1].toLocaleLowerCase();
    const val = match[2].trim().toLocaleLowerCase();
    if (!val) continue;
    if (key === 'role') roleTokens.push(val);
    else if (key === 'status') statusTokens.push(val);
    else if (key === 'branch') branchTokens.push(val);
  }

  return { roleTokens, statusTokens, branchTokens, freeTerms };
}

function matchesStatusToken(userStatus: string | null | undefined, token: string): boolean {
  const status = normalizedText(userStatus);
  if (token === 'सक्रिय' || 'active'.startsWith(token)) return status === 'active';
  if (token === 'निष्क्रिय' || 'inactive'.startsWith(token)) return status === 'inactive';
  return status.includes(token);
}

export function filterUserRecords(
  users: readonly UserRecord[],
  criteria: UserFilterCriteria,
): UserRecord[] {
  const { roleTokens, statusTokens, branchTokens, freeTerms } = parseTypedSearch(criteria.search);
  const roleFilter = criteria.role === 'all' ? '' : normalizedText(criteria.role);
  const statusFilter = criteria.status === 'all' ? '' : criteria.status;
  const branchFilter = criteria.branch === 'all' ? '' : normalizedText(criteria.branch);

  return users.filter((user) => {
    const userRole = normalizedText(user.role);
    const userStatus = normalizedText(user.status);
    const userBranchName = normalizedText(user.branchName);
    const userBranchId = normalizedText(user.branchId);

    if (roleFilter && userRole !== roleFilter) return false;
    if (statusFilter && userStatus !== statusFilter) return false;
    if (branchFilter && userBranchId !== branchFilter && userBranchName !== branchFilter) {
      return false;
    }

    if (roleTokens.some((token) => !userRole.includes(token))) return false;
    if (statusTokens.some((token) => !matchesStatusToken(user.status, token))) return false;
    if (branchTokens.some((token) => !`${userBranchName} ${userBranchId}`.includes(token))) {
      return false;
    }

    if (freeTerms.length > 0) {
      const searchable = `${user.name} ${user.email} ${user.role} ${user.branchName ?? ''} ${user.branchId ?? ''} ${user.status ?? ''} ${user.id}`
        .toLocaleLowerCase();
      if (freeTerms.some((term) => !searchable.includes(term))) return false;
    }

    return true;
  });
}

function lastLoginTimestamp(value: string | null | undefined): number {
  if (!value) return -1;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : -1;
}

export function sortUserRecords(
  users: readonly UserRecord[],
  sortKey: UserSortKey,
  direction: SortDirection,
): UserRecord[] {
  if (!direction) return [...users];
  const factor = direction === 'asc' ? 1 : -1;

  return [...users].sort((left, right) => {
    if (sortKey === 'lastLogin') {
      const diff = lastLoginTimestamp(left.lastLoginAt) - lastLoginTimestamp(right.lastLoginAt);
      if (diff !== 0) return diff * factor;
      return left.name.localeCompare(right.name, 'ne') * factor;
    }

    const leftVal = sortKey === 'name'
      ? (left.name || '')
      : sortKey === 'email'
        ? left.email
        : sortKey === 'branch'
          ? (left.branchName || left.branchId || '')
          : sortKey === 'role'
            ? left.role
            : (left.status || '');
    const rightVal = sortKey === 'name'
      ? (right.name || '')
      : sortKey === 'email'
        ? right.email
        : sortKey === 'branch'
          ? (right.branchName || right.branchId || '')
          : sortKey === 'role'
            ? right.role
            : (right.status || '');

    return leftVal.localeCompare(rightVal, 'ne', { sensitivity: 'base' }) * factor;
  });
}

export function formatLastLogin(
  lastLoginAt: string | null | undefined,
  neverLabel: string,
): string {
  if (!lastLoginAt) return neverLabel;
  const parsed = new Date(lastLoginAt);
  if (Number.isNaN(parsed.getTime())) return neverLabel;

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(parsed);
}
