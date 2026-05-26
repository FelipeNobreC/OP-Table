'use client';

import { createClient } from './supabase/client';
import type { ApiError } from './types';

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

/** Get the current session JWT, or null if not logged in. */
async function getToken(): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Core fetch wrapper — adds auth header, throws ApiClientError on failure. */
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = await getToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });

  if (!res.ok) {
    let errBody: { error?: ApiError } = {};
    try {
      errBody = (await res.json()) as { error?: ApiError };
    } catch { /* ignore */ }

    throw new ApiClientError(
      errBody.error?.code ?? 'HTTP_ERROR',
      errBody.error?.message ?? `HTTP ${res.status}`,
      res.status,
      errBody.error?.details,
    );
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// ─── Rooms ────────────────────────────────────────────────────────────────────

export const roomsApi = {
  list: (params?: { format?: string; cursor?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.format) qs.set('format', params.format);
    if (params?.cursor) qs.set('cursor', params.cursor);
    if (params?.limit) qs.set('limit', String(params.limit));
    return apiFetch<import('./types').ApiResponse<import('./types').Room[]>>(
      `/api/rooms?${qs.toString()}`,
    );
  },

  get: (id: string) =>
    apiFetch<import('./types').ApiResponse<import('./types').Room>>(`/api/rooms/${id}`),

  create: (body: { name: string; format: string }) =>
    apiFetch<import('./types').ApiResponse<import('./types').Room>>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  join: (id: string, body?: { deckId?: string }) =>
    apiFetch<import('./types').ApiResponse<import('./types').Room>>(`/api/rooms/${id}/join`, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),

  leave: (id: string) =>
    apiFetch<void>(`/api/rooms/${id}/leave`, { method: 'POST', body: '{}' }),

  start: (id: string) =>
    apiFetch<import('./types').ApiResponse<import('./types').Room>>(`/api/rooms/${id}/start`, {
      method: 'POST',
      body: '{}',
    }),

  kick: (id: string, userId: string) =>
    apiFetch<void>(`/api/rooms/${id}/kick`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  panic: (id: string) =>
    apiFetch<void>(`/api/rooms/${id}/panic`, { method: 'POST', body: '{}' }),

  scanBase64: (id: string, imageBase64: string) =>
    apiFetch<import('./types').ApiResponse<import('./types').ScanResult>>(
      `/api/rooms/${id}/scan/base64`,
      {
        method: 'POST',
        body: JSON.stringify({ imageBase64 }),
      },
    ),
};

// ─── Decks ────────────────────────────────────────────────────────────────────

export const decksApi = {
  listMine: () =>
    apiFetch<import('./types').ApiResponse<import('./types').Deck[]>>('/api/decks/me'),

  get: (id: string) =>
    apiFetch<import('./types').ApiResponse<import('./types').Deck>>(`/api/decks/${id}`),

  create: (body: { name: string; leaderCardId: string; format: string; cards: Array<{ cardId: string; quantity: number }> }) =>
    apiFetch<import('./types').ApiResponse<import('./types').Deck>>('/api/decks', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  update: (id: string, body: { name?: string; leaderCardId?: string; cards?: Array<{ cardId: string; quantity: number }>; isPublic?: boolean }) =>
    apiFetch<import('./types').ApiResponse<import('./types').Deck>>(`/api/decks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  delete: (id: string) =>
    apiFetch<void>(`/api/decks/${id}`, { method: 'DELETE' }),
};

// ─── Cards ────────────────────────────────────────────────────────────────────

export const cardsApi = {
  search: (q: string, params?: { type?: string; color?: string; set?: string; limit?: number }) => {
    const qs = new URLSearchParams({ q });
    if (params?.type) qs.set('type', params.type);
    if (params?.color) qs.set('color', params.color);
    if (params?.set) qs.set('set', params.set);
    if (params?.limit) qs.set('limit', String(params.limit));
    return apiFetch<import('./types').ApiResponse<import('./types').Card[]>>(
      `/api/cards/search?${qs.toString()}`,
    );
  },

  get: (id: string) =>
    apiFetch<import('./types').ApiResponse<import('./types').Card>>(`/api/cards/${id}`),
};

// ─── Profile ──────────────────────────────────────────────────────────────────

export const profileApi = {
  getMe: () =>
    apiFetch<import('./types').ApiResponse<import('./types').UserProfile>>('/api/users/me'),

  getByNickname: (nickname: string) =>
    apiFetch<import('./types').ApiResponse<import('./types').UserProfile>>(
      `/api/users/${encodeURIComponent(nickname)}`,
    ),

  update: (body: { nickname?: string; avatarUrl?: string }) =>
    apiFetch<import('./types').ApiResponse<import('./types').UserProfile>>('/api/users/me', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  upsert: (body: { nickname: string }) =>
    apiFetch<import('./types').ApiResponse<import('./types').UserProfile>>('/api/users/me', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
};

// ─── RTC ─────────────────────────────────────────────────────────────────────

export const rtcApi = {
  getIceServers: () =>
    apiFetch<import('./types').ApiResponse<import('./types').IceServersResponse>>(
      '/api/rtc/ice-servers',
    ),
};

// ─── Moderation ───────────────────────────────────────────────────────────────

export const moderationApi = {
  report: (body: { reportedUserId: string; roomId?: string; reason: string; details?: string }) =>
    apiFetch<import('./types').ApiResponse<{ id: string }>>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  block: (userId: string) =>
    apiFetch<void>(`/api/users/${userId}/block`, { method: 'POST', body: '{}' }),

  unblock: (userId: string) =>
    apiFetch<void>(`/api/users/${userId}/block`, { method: 'DELETE' }),

  listBlocks: () =>
    apiFetch<import('./types').ApiResponse<Array<{ blockedId: string; nickname: string; createdAt: string }>>>(
      '/api/users/me/blocks',
    ),
};
