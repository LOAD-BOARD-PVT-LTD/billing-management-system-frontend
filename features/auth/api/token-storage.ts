const TOKEN_KEY = 'billing_access_token';
const SANGH_BRANCH_KEY = 'billing_sangh_branch';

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
