'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { decksApi } from '@/lib/api';

export function useMyDecks() {
  return useQuery({
    queryKey: ['decks', 'mine'],
    queryFn: () => decksApi.listMine(),
    select: (data) => data.data,
  });
}

export function useDeck(id: string) {
  return useQuery({
    queryKey: ['deck', id],
    queryFn: () => decksApi.get(id),
    select: (data) => data.data,
    enabled: !!id,
  });
}

export function useCreateDeck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: decksApi.create,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['decks', 'mine'] }),
  });
}

export function useUpdateDeck(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Parameters<typeof decksApi.update>[1]) =>
      decksApi.update(id, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['decks', 'mine'] });
      void qc.invalidateQueries({ queryKey: ['deck', id] });
    },
  });
}

export function useDeleteDeck() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => decksApi.delete(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['decks', 'mine'] }),
  });
}
