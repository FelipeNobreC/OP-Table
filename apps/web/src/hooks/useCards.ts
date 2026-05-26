'use client';

import { useQuery } from '@tanstack/react-query';
import { cardsApi } from '@/lib/api';

export function useCardSearch(q: string, params?: {
  type?: string;
  color?: string;
  set?: string;
  limit?: number;
}) {
  return useQuery({
    queryKey: ['cards', 'search', q, params],
    queryFn: () => cardsApi.search(q, params),
    enabled: q.length >= 2,
    select: (data) => data.data,
    staleTime: 60_000,
  });
}

export function useCard(id: string) {
  return useQuery({
    queryKey: ['card', id],
    queryFn: () => cardsApi.get(id),
    select: (data) => data.data,
    enabled: !!id,
    staleTime: 5 * 60_000,
  });
}
