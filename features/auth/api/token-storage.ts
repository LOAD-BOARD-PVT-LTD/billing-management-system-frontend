const TOKEN_KEY = 'billing_access_token';
const SANGH_BRANCH_KEY = 'billing_sangh_branch';

export const AUTH_SESSION_COOKIE_NAMES = {
  accessToken: 'bms_access_token',
  sanghBranch: 'bms_sangh_branch',
  tenantId: 'bms_tenant_id',
  branchId: 'bms_branch_id',
} as const;

export interface SessionCookieSyncPayload {
  token?: string;
  sanghBranch?: string | null;
  tenantId?: string | null;
  branchId?: string | null;
}

let lastSyncedSessionSignature: string | null = null;

function isBrowserDocumentAvailable(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined' && typeof fetch === 'function';
}

export async function syncSessionCookie(payload: SessionCookieSyncPayload): Promise<void> {
  if (!isBrowserDocumentAvailable()) return;
  const signature = JSON.stringify({
    token: payload.token ?? null,
    sanghBranch: payload.sanghBranch ?? undefined,
    tenantId: payload.tenantId ?? undefined,
    branchId: payload.branchId ?? undefined,
  });
  if (signature === lastSyncedSessionSignature) return;

  try {
    const response = await fetch('/api/auth/session', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      lastSyncedSessionSignature = signature;
    }
  } catch {
    // Non-fatal: client Bearer header auth remains authoritative.
  }
}

export async function clearSessionCookie(): Promise<void> {
  lastSyncedSessionSignature = null;
  if (!isBrowserDocumentAvailable()) return;
  try {
    await fetch('/api/auth/session', {
      method: 'DELETE',
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    // Non-fatal cleanup.
  }
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setAccessToken(token: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, token);
}

export function getStoredSanghBranch(): string | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(SANGH_BRANCH_KEY);
  const trimmed = raw?.trim();
  return trimmed || null;
}

export function setStoredSanghBranch(sanghBranch: string | null | undefined): void {
  if (typeof window === 'undefined') return;
  const trimmed = typeof sanghBranch === 'string' ? sanghBranch.trim() : '';
  if (trimmed) {
    localStorage.setItem(SANGH_BRANCH_KEY, trimmed);
  } else {
    localStorage.removeItem(SANGH_BRANCH_KEY);
  }
}

export function removeStoredSanghBranch(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(SANGH_BRANCH_KEY);
}

export function removeAccessToken(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(SANGH_BRANCH_KEY);
}
