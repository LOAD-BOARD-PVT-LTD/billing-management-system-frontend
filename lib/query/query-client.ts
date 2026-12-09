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
      staleTime: 0,
      gcTime: typeof window === 'undefined' ? Infinity : 0,
      refetchOnMount: 'always',
      refetchOnWindowFocus: false,
      retry: shouldRetryQuery,
    },
    mutations: {
      retry: false,
    },
  },
});
