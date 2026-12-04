import { canAny } from '@/features/permissions/utils/permission-helpers';
import type { NormalizedPermissions } from '@/features/permissions/types/permission.types';
import { Role, type User } from '@/types/auth';

export function slugifyTenantId(sanghName: string): string {
  const trimmed = sanghName.trim().toLocaleLowerCase();
  if (!trimmed) return 'default';

  const asciiSlug = trimmed
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');

  if (asciiSlug) {
    return asciiSlug;
  }

  // Deterministic UTF-8 fallback when the Sangh name is written purely in Devanagari.
  let hash = 2166136261;
  for (let index = 0; index < trimmed.length; index += 1) {
    hash ^= trimmed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `sangh-${(hash >>> 0).toString(36)}`;
}

export function mergeAvailableTenants(sources: {
  sthaniyaBranches?: readonly string[];
  currentSanghBranch?: string | null;
  fallbackSanghBranch?: string | null;
  extraTenants?: readonly string[];
}): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const pushUnique = (raw: string | null | undefined) => {
    const cleaned = typeof raw === 'string' ? raw.trim() : '';
    if (!cleaned) return;
    const key = cleaned.toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(cleaned);
  };

  pushUnique(sources.currentSanghBranch);
  pushUnique(sources.fallbackSanghBranch);
  for (const branch of sources.sthaniyaBranches ?? []) {
    pushUnique(branch);
  }
  for (const tenant of sources.extraTenants ?? []) {
    pushUnique(tenant);
  }

  return result;
}

export function canAccessPlatformControlPlane(
  user: Pick<User, 'role'> | null | undefined,
  permissions: NormalizedPermissions | null | undefined,
): boolean {
  if (!user) return false;
  if (user.role === Role.SuperAdmin || user.role.trim().toLocaleLowerCase() === 'superadmin') {
    return true;
  }
  if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') {
    return false;
  }
  return canAny(permissions, [
    { resource: 'PermissionResource', action: 'MANAGE' },
    { resource: 'SettingResource', action: 'MANAGE' },
  ]);
}
