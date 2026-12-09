import { getAccessToken, removeAccessToken } from '@/features/auth/api/token-storage';
import { clearApiRequestContext, getApiRequestContext } from '@/lib/api/request-context';

export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getAccessToken();
  const { tenantId, branchId } = getApiRequestContext();

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (tenantId && !headers.has('X-Tenant-Id')) {
    headers.set('X-Tenant-Id', tenantId);
  }
  if (branchId && !headers.has('X-Branch-Id')) {
    headers.set('X-Branch-Id', branchId);
  }

  const response = await fetch(input, {
    ...init,
    cache: init.cache ?? 'no-store',
    headers,
  });

  if (response.status === 401 && token) {
    removeAccessToken();
    clearApiRequestContext();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
  }

  return response;
}
