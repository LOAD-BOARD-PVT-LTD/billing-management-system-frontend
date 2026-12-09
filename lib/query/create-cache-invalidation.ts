import type { QueryClient } from '@tanstack/react-query';

import { registerResponseInterceptor } from '@/lib/api/interceptors';
import { clearInFlightGetRequests, isResourceCreateRequest } from '@/lib/api/request';

/**
 * Marks all cached TanStack queries as invalidated without triggering eager refetches.
 * Queries refresh lazily when an active component or route next accesses them.
 */
export function invalidateAllFrontendCachesLazily(queryClient: QueryClient): Promise<void> {
  clearInFlightGetRequests();
  return queryClient.invalidateQueries({ refetchType: 'none' });
}

/**
 * Subscribes to API responses and lazily invalidates all frontend caches whenever any resource create succeeds.
 */
export function registerCreateCacheInvalidation(queryClient: QueryClient): () => void {
  return registerResponseInterceptor(({ path, method, response }) => {
    if (response.ok && isResourceCreateRequest(method, path)) {
      void invalidateAllFrontendCachesLazily(queryClient);
    }
  });
}
