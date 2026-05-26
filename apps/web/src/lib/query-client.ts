import { QueryClient } from '@tanstack/react-query';
import { ApiClientError } from './api';

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,         // 30 s
        retry: (failureCount, error) => {
          if (error instanceof ApiClientError && error.status < 500) return false;
          return failureCount < 2;
        },
      },
    },
  });
}

// Browser singleton — re-used across renders
let browserQueryClient: QueryClient | undefined;

export function getQueryClient() {
  if (typeof window === 'undefined') {
    // Server: always make a new client
    return makeQueryClient();
  }
  if (!browserQueryClient) {
    browserQueryClient = makeQueryClient();
  }
  return browserQueryClient;
}
