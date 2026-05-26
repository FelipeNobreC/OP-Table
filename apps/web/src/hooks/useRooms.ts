'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { roomsApi } from '@/lib/api';

export function useRooms(format?: string | undefined) {
  return useQuery({
    queryKey: ['rooms', format],
    queryFn: () => roomsApi.list(format ? { format } : {}),
    refetchInterval: 10_000, // auto-refresh every 10s
    select: (data) => data.data,
  });
}

export function useRoom(id: string) {
  return useQuery({
    queryKey: ['room', id],
    queryFn: () => roomsApi.get(id),
    select: (data) => data.data,
    enabled: !!id,
  });
}

export function useCreateRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; format: string }) => roomsApi.create(body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['rooms'] }),
  });
}

export function useJoinRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, deckId }: { id: string; deckId?: string }) =>
      roomsApi.join(id, deckId ? { deckId } : {}),
    onSuccess: (_data, { id }) => {
      void qc.invalidateQueries({ queryKey: ['rooms'] });
      void qc.invalidateQueries({ queryKey: ['room', id] });
    },
  });
}

export function useLeaveRoom() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => roomsApi.leave(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['rooms'] }),
  });
}
