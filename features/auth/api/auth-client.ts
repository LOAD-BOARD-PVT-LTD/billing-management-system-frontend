import { Role, type LoginCredentials, type User } from '@/types/auth';
import { endpoints } from '@/lib/api/endpoints';
import { buildApiUrl } from '@/lib/api/request';
import { authenticatedFetch } from '@/lib/authentication/authenticated-fetch';
import { clearStoredTenantSelections } from '@/lib/tenant/tenant-storage';
import {
  clearSessionCookie,
  getAccessToken,
  getStoredSanghBranch,
  removeAccessToken,
  setAccessToken,
  setStoredSanghBranch,
  syncSessionCookie,
} from './token-storage';

type BackendLoginResponse = {
  id?: string | number;
  name?: string;
  email: string;
  role: string;
  token: string;
  tenantId?: string;
  tenant_id?: string;
  userId?: string | number;
  user_id?: string | number;
  branchId?: string | number;
  branch_id?: string | number;
  branchName?: string;
  sanghBranch?: string;
  SanghBranch?: string;
  sangh_branch?: string;
  effectivePermissions?: unknown;
  permissionPolicy?: unknown;
  permissionResource?: unknown;
  allBranches?: boolean;
  sthaniyaBranches?: unknown[];
  canSelectAllBranches?: boolean;
  message?: string;
  error?: { message?: string };
};

export type LoginRequestResult = {
  user: User;
  embeddedPermissions?: unknown;
  embeddedAccess?: {
    sthaniyaBranches: unknown[];
    allBranches: boolean;
    canSelectAllBranches: boolean;
  };
};

type JwtClaims = {
  sub?: string;
  userId?: string | number;
  user_id?: string | number;
  name?: string;
  email?: string;
  role?: string;
  tenantId?: string;
  tenant_id?: string;
  branchId?: string | number;
  branch_id?: string | number;
  branchIds?: Array<string | number>;
  branch_ids?: Array<string | number>;
  branchName?: string;
  branch_name?: string;
  sanghBranch?: string;
  SanghBranch?: string;
  sangh_branch?: string;
  exp?: number;
};

export function normalizeRole(role: string): User['role'] {
  const trimmed = role.trim();
  if (!trimmed) {
    throw new Error('Account role is required.');
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === 'superadmin' || normalized === 'super_admin' || normalized === 'super-admin') {
    return Role.SuperAdmin;
  }
  if (normalized === 'admin') return Role.Admin;
  if (normalized === 'user') return Role.User;
  if (normalized === 'operator') return Role.Operator;
  if (normalized === 'cashier') return Role.Cashier;
  return trimmed;
}

function decodeBase64UrlUtf8(base64Url: string): string {
  const base64 = base64Url.replace(/-/gu, '+').replace(/_/gu, '/');
  const paddedBase64 = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(paddedBase64);
  if (typeof TextDecoder === 'undefined') {
    return binary;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function normalizeId(value: string | number | undefined): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

function normalizeBranchIds(claims: JwtClaims): string[] | undefined {
  const raw = claims.branchIds ?? claims.branch_ids;
  if (!Array.isArray(raw)) return undefined;
  const ids = raw
    .map((item) => normalizeId(item))
    .filter((item): item is string => Boolean(item));
  return ids.length > 0 ? Array.from(new Set(ids)) : undefined;
}

export function parseUserFromAccessToken(token: string | null): User | null {
  if (!token) return null;

  try {
    const payload = token.split('.')[1];
    if (!payload) return null;

    const claims = JSON.parse(decodeBase64UrlUtf8(payload)) as JwtClaims;
    const email = claims.email ?? claims.sub;

    if (!email || !claims.role || (claims.exp && claims.exp * 1000 <= Date.now())) {
      return null;
    }

    const userId = normalizeId(claims.userId ?? claims.user_id ?? (claims.sub !== email ? claims.sub : undefined));
    const tenantId = normalizeId(claims.tenantId ?? claims.tenant_id);
    const sanghBranch = normalizeId(claims.sanghBranch ?? claims.SanghBranch ?? claims.sangh_branch);
    const branchId = normalizeId(claims.branchId ?? claims.branch_id);
    const branchIds = normalizeBranchIds(claims);
    const branchName = (claims.branchName ?? claims.branch_name ?? sanghBranch)?.trim() || undefined;

    return {
      id: email,
      ...(userId ? { userId } : {}),
      ...(claims.name?.trim() ? { name: claims.name.trim() } : {}),
      email,
      role: normalizeRole(claims.role),
      ...(tenantId ? { tenantId } : {}),
      ...(sanghBranch ? { sanghBranch } : {}),
      ...(branchId ? { branchId } : {}),
      ...(branchIds ? { branchIds } : {}),
      ...(branchName ? { branchName } : {}),
    };
  } catch {
    return null;
  }
}

function userFromAccessToken(token = getAccessToken()): User | null {
  if (!token) return null;
  const user = parseUserFromAccessToken(token);
  if (!user) {
    removeAccessToken();
    return null;
  }
  if (!user.sanghBranch) {
    const storedSanghBranch = getStoredSanghBranch();
    if (storedSanghBranch) {
      return {
        ...user,
        sanghBranch: storedSanghBranch,
        ...(user.branchName ? {} : { branchName: storedSanghBranch }),
      };
    }
  }
  return user;
}

export async function loginRequest(
  credentials: LoginCredentials,
): Promise<LoginRequestResult> {
  removeAccessToken();
  clearStoredTenantSelections();

  const response = await fetch(buildApiUrl(endpoints.auth.login), {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(credentials),
  });

  const result = (await response.json().catch(() => null)) as BackendLoginResponse | null;

  if (!response.ok || !result?.email || !result.role || !result.token) {
    throw new Error(result?.error?.message ?? result?.message ?? 'Login failed');
  }

  setAccessToken(result.token);
  const parsedUser = userFromAccessToken(result.token);
  if (!parsedUser) {
    removeAccessToken();
    throw new Error('Login token did not contain a valid user identity and role.');
  }
  if (parsedUser.email.toLowerCase() !== result.email.trim().toLowerCase()) {
    removeAccessToken();
    throw new Error('Login response email does not match the access token.');
  }
  if (parsedUser.role.toLowerCase() !== normalizeRole(result.role).toLowerCase()) {
    removeAccessToken();
    throw new Error('Login response role does not match the access token role.');
  }

  const fallbackTenantId = normalizeId(result.tenantId ?? result.tenant_id);
  const fallbackUserId = normalizeId(result.userId ?? result.user_id ?? result.id);
  const fallbackName = result.name?.trim() || undefined;
  const fallbackBranchId = normalizeId(result.branchId ?? result.branch_id);
  const responseSanghBranch = normalizeId(result.sanghBranch ?? result.SanghBranch ?? result.sangh_branch);
  const resolvedSanghBranch = responseSanghBranch ?? parsedUser.sanghBranch;
  setStoredSanghBranch(resolvedSanghBranch);
  const fallbackBranchName = (result.branchName ?? resolvedSanghBranch)?.trim() || undefined;

  const user: User = {
    ...parsedUser,
    ...(parsedUser.name ? {} : (fallbackName ? { name: fallbackName } : {})),
    ...(parsedUser.userId ? {} : (fallbackUserId ? { userId: fallbackUserId } : {})),
    ...(parsedUser.tenantId ? {} : (fallbackTenantId ? { tenantId: fallbackTenantId } : {})),
    ...(resolvedSanghBranch ? { sanghBranch: resolvedSanghBranch } : {}),
    ...(parsedUser.branchId ? {} : (fallbackBranchId ? { branchId: fallbackBranchId } : {})),
    ...(parsedUser.branchName ? {} : (fallbackBranchName ? { branchName: fallbackBranchName } : {})),
  };

  await syncSessionCookie({
    token: result.token,
    sanghBranch: user.sanghBranch ?? null,
    tenantId: user.tenantId ?? null,
    branchId: user.branchId ?? null,
  });

  const embeddedPermissions = result.effectivePermissions ?? result.permissionPolicy ?? result.permissionResource;
  const embeddedAccess = Array.isArray(result.sthaniyaBranches) || result.allBranches !== undefined
    ? {
        sthaniyaBranches: Array.isArray(result.sthaniyaBranches) ? result.sthaniyaBranches : [],
        allBranches: Boolean(result.allBranches),
        canSelectAllBranches: Boolean(result.canSelectAllBranches ?? result.allBranches),
      }
    : undefined;

  return {
    user,
    ...(embeddedPermissions ? { embeddedPermissions } : {}),
    ...(embeddedAccess ? { embeddedAccess } : {}),
  };
}

export async function currentUserRequest(): Promise<User | null> {
  const token = getAccessToken();
  const user = userFromAccessToken(token);
  if (user && token) {
    void syncSessionCookie({
      token,
      sanghBranch: user.sanghBranch ?? null,
      tenantId: user.tenantId ?? null,
      branchId: user.branchId ?? null,
    });
  } else if (!user) {
    void clearSessionCookie();
  }
  return user;
}

export async function logoutRequest(): Promise<void> {
  const token = getAccessToken();
  try {
    if (token) {
      await authenticatedFetch(buildApiUrl(endpoints.auth.logout), {
        method: 'POST',
      }).catch(() => undefined);
    }
  } finally {
    removeAccessToken();
    clearStoredTenantSelections();
    await clearSessionCookie();
  }
}
