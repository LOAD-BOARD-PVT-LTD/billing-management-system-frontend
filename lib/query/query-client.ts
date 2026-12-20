import { QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/lib/api/errors';

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (isApiError(error) && error.status >= 400 && error.status < 500) {
    return false;
  }
  return true;
}

export const createQueryClient = () => new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      gcTime: typeof window === 'undefined' ? Infinity : 5 * 60_000,
      refetchOnMount: true,
      refetchOnWindowFocus: false,
      retry: shouldRetryQuery,
    },
    mutations: {
      retry: false,
    },
  },
});
