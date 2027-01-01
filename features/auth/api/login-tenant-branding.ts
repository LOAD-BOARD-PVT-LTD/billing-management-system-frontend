import { endpoints } from '@/lib/api/endpoints';
import { buildApiUrl } from '@/lib/api/request';
import { resolvePublicFileUrl } from '@/shared/files';

export const LOGIN_TENANT_BRANDING_STORAGE_KEY = 'billing_login_tenant_branding_v1';
const MAX_CACHED_EMAILS = 25;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

const NON_TENANT_NAMES = new Set([
  'all',
  'platform',
  'default',
  'सदस्यता शुल्क व्यवस्थापन प्रणाली',
  'membership billing system',
]);

export interface LoginTenantBranding {
  name: string;
  nameEnglish?: string;
  sanghBranch?: string;
  logoUrl?: string;
  source: 'api' | 'cache';
}

export type LoginTenantBrandingLookupResult =
  | { status: 'found'; branding: LoginTenantBranding }
  | { status: 'not_found' }
  | { status: 'unavailable' };

interface CachedBrandingEntry {
  name: string;
  nameEnglish?: string;
  sanghBranch?: string;
  logoUrl?: string;
  updatedAt: number;
}

type CachedBrandingMap = Record<string, CachedBrandingEntry>;

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase();
}

export function isLookupEligibleEmail(email: string): boolean {
  return EMAIL_PATTERN.test(normalizeEmailKey(email));
}

export function isDisplayableTenantName(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return !NON_TENANT_NAMES.has(trimmed.toLowerCase());
}

function readStringField(
  record: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function normalizeSanghBranchValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') return undefined;
  return trimmed;
}

function sanitizeLogoUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const resolved = resolvePublicFileUrl(trimmed);
  return resolved && resolved.trim() ? resolved.trim() : undefined;
}

export function normalizeLoginTenantBrandingResponse(
  payload: unknown,
): { found: boolean; branding: Omit<LoginTenantBranding, 'source'> | null } {
  const root = asObject(payload);
  if (!root) {
    return { found: false, branding: null };
  }
  if (root.found === false || root.exists === false) {
    return { found: false, branding: null };
  }

  const candidate = (
    asObject(root.data)
    ?? asObject(root.tenant)
    ?? asObject(root.organization)
    ?? asObject(root.branding)
    ?? root
  );

  if (candidate.found === false || candidate.exists === false) {
    return { found: false, branding: null };
  }

  const sanghBranch = normalizeSanghBranchValue(
    readStringField(candidate, ['sanghBranch', 'SanghBranch', 'sangh_branch']),
  );
  const rawName = (
    readStringField(candidate, [
      'nameNepali',
      'organizationName',
      'entity',
      'Entity',
      'tenantName',
      'sanghName',
      'name',
    ])
    ?? sanghBranch
    ?? ''
  );

  if (!isDisplayableTenantName(rawName)) {
    return { found: false, branding: null };
  }

  const nameEnglish = readStringField(candidate, ['nameEnglish', 'organizationNameEnglish']);
  const logoUrl = sanitizeLogoUrl(
    readStringField(candidate, ['logoUrl', 'logo_url', 'logo', 'tenantLogoUrl']),
  );

  return {
    found: true,
    branding: {
      name: rawName.trim(),
      ...(nameEnglish && isDisplayableTenantName(nameEnglish) ? { nameEnglish } : {}),
      ...(sanghBranch ? { sanghBranch } : {}),
      ...(logoUrl ? { logoUrl } : {}),
    },
  };
}

function readCacheMap(): CachedBrandingMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOGIN_TENANT_BRANDING_STORAGE_KEY);
    if (!raw) return {};
    const parsed = asObject(JSON.parse(raw));
    if (!parsed) return {};
    const result: CachedBrandingMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      const entry = asObject(value);
      if (!entry) continue;
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      if (!isDisplayableTenantName(name)) continue;
      const nameEnglish = typeof entry.nameEnglish === 'string' && isDisplayableTenantName(entry.nameEnglish)
        ? entry.nameEnglish.trim()
        : undefined;
      const sanghBranch = normalizeSanghBranchValue(entry.sanghBranch);
      const logoUrl = sanitizeLogoUrl(entry.logoUrl);
      const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : 0;
      result[normalizeEmailKey(key)] = {
        name,
        ...(nameEnglish ? { nameEnglish } : {}),
        ...(sanghBranch ? { sanghBranch } : {}),
        ...(logoUrl ? { logoUrl } : {}),
        updatedAt,
      };
    }
    return result;
  } catch {
    return {};
  }
}

function writeCacheMap(map: CachedBrandingMap): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_CACHED_EMAILS);
    if (entries.length === 0) {
      window.localStorage.removeItem(LOGIN_TENANT_BRANDING_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      LOGIN_TENANT_BRANDING_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore storage quota or private browsing failures
  }
}

export function readCachedLoginTenantBranding(email: string): LoginTenantBranding | null {
  const key = normalizeEmailKey(email);
  if (!isLookupEligibleEmail(key)) return null;
  const entry = readCacheMap()[key];
  if (!entry) return null;
  return {
    name: entry.name,
    ...(entry.nameEnglish ? { nameEnglish: entry.nameEnglish } : {}),
    ...(entry.sanghBranch ? { sanghBranch: entry.sanghBranch } : {}),
    ...(entry.logoUrl ? { logoUrl: entry.logoUrl } : {}),
    source: 'cache',
  };
}

export function writeCachedLoginTenantBranding(
  email: string,
  branding: {
    name?: string | null;
    nameEnglish?: string | null;
    sanghBranch?: string | null;
    logoUrl?: string | null;
  },
): void {
  const key = normalizeEmailKey(email);
  if (!isLookupEligibleEmail(key)) return;
  const name = typeof branding.name === 'string' ? branding.name.trim() : '';
  if (!isDisplayableTenantName(name)) return;
  const nameEnglish = typeof branding.nameEnglish === 'string' && isDisplayableTenantName(branding.nameEnglish)
    ? branding.nameEnglish.trim()
    : undefined;
  const sanghBranch = normalizeSanghBranchValue(branding.sanghBranch);
  const logoUrl = sanitizeLogoUrl(branding.logoUrl);

  const map = readCacheMap();
  map[key] = {
    name,
    ...(nameEnglish ? { nameEnglish } : {}),
    ...(sanghBranch ? { sanghBranch } : {}),
    ...(logoUrl ? { logoUrl } : {}),
    updatedAt: Date.now(),
  };
  writeCacheMap(map);
}

export function removeCachedLoginTenantBranding(email: string): void {
  const key = normalizeEmailKey(email);
  if (!key) return;
  const map = readCacheMap();
  if (!(key in map)) return;
  delete map[key];
  writeCacheMap(map);
}

export async function fetchLoginTenantBranding(
  email: string,
  signal?: AbortSignal,
): Promise<LoginTenantBrandingLookupResult> {
  const normalizedEmail = normalizeEmailKey(email);
  if (!isLookupEligibleEmail(normalizedEmail)) {
    return { status: 'not_found' };
  }

  try {
    const response = await fetch(buildApiUrl(endpoints.auth.tenantBranding(normalizedEmail)), {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
      signal,
    });

    if (!response.ok) {
      return { status: 'unavailable' };
    }

    const payload = (await response.json().catch(() => null)) as unknown;
    const normalized = normalizeLoginTenantBrandingResponse(payload);
    if (!normalized.found || !normalized.branding) {
      removeCachedLoginTenantBranding(normalizedEmail);
      return { status: 'not_found' };
    }

    writeCachedLoginTenantBranding(normalizedEmail, normalized.branding);
    return {
      status: 'found',
      branding: {
        ...normalized.branding,
        source: 'api',
      },
    };
  } catch {
    return { status: 'unavailable' };
  }
}
