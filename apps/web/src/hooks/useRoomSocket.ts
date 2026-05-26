'use client';

import { useEffect, useRef, useCallback, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { WsMessage, WsEventType, Room, GameState, ChatMessage } from '@/lib/types';

export type WsStatus = 'connecting' | 'connected' | 'disconnected' | 'reconnecting';

type MessageHandler<T = unknown> = (payload: T) => void;

interface UseRoomSocketOptions {
  roomId: string;
  enabled?: boolean;
  onRoomUpdate?: MessageHandler<Room | null>;
  onGameStarted?: MessageHandler<{ offerer: string; answerer: string }>;
  onGameStateUpdated?: MessageHandler<GameState>;
  onGameStateSnapshot?: MessageHandler<GameState>;
  onChat?: MessageHandler<ChatMessage>;
  onWebRTCOffer?: MessageHandler<unknown>;
  onWebRTCAnswer?: MessageHandler<unknown>;
  onWebRTCIceCandidate?: MessageHandler<unknown>;
  onWebRTCRenegotiate?: MessageHandler<unknown>;
  onPlayerKicked?: MessageHandler<{ userId: string }>;
  onPanicShutdown?: MessageHandler<{ initiatedBy: string }>;
  onPlayerJoined?: MessageHandler<unknown>;
  onPlayerLeft?: MessageHandler<{ userId: string }>;
}

const WS_BASE = process.env['NEXT_PUBLIC_WS_URL'] ?? 'ws://localhost:3001';
const RECONNECT_DELAYS = [1000, 2000, 5000, 10000, 30000];

export function useRoomSocket(opts: UseRoomSocketOptions) {
  const {
    roomId,
    enabled = true,
    onRoomUpdate,
    onGameStarted,
    onGameStateUpdated,
    onGameStateSnapshot,
    onChat,
    onWebRTCOffer,
    onWebRTCAnswer,
    onWebRTCIceCandidate,
    onWebRTCRenegotiate,
    onPlayerKicked,
    onPanicShutdown,
    onPlayerJoined,
    onPlayerLeft,
  } = opts;

  const wsRef         = useRef<WebSocket | null>(null);
  const retryCountRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef    = useRef(true);
  const [status, setStatus] = useState<WsStatus>('disconnected');

  // Stable refs for callbacks (avoids reconnecting on every render)
  const handlersRef = useRef(opts);
  handlersRef.current = opts;

  const send = useCallback((msg: WsMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const sendGameAction = useCallback((action: unknown) => {
    send({ type: 'game_action', payload: action });
  }, [send]);

  const sendChat = useCallback((message: string) => {
    send({ type: 'chat_message', payload: { message } });
  }, [send]);

  const connect = useCallback(async () => {
    if (!mountedRef.current || !enabled) return;

    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;

    const url = `${WS_BASE}/ws/rooms/${roomId}?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(url);
    wsRef.current = ws;
    setStatus('connecting');

    ws.onopen = () => {
      if (!mountedRef.current) { ws.close(); return; }
      retryCountRef.current = 0;
      setStatus('connected');
    };

    ws.onmessage = (event: MessageEvent) => {
      let msg: WsMessage;
      try {
        msg = JSON.parse(String(event.data)) as WsMessage;
      } catch { return; }

      const h = handlersRef.current;
      const p = msg.payload;

      switch (msg.type as WsEventType) {
        case 'room_state_updated':   h.onRoomUpdate?.(p as Room | null); break;
        case 'game_started':         h.onGameStarted?.(p as { offerer: string; answerer: string }); break;
        case 'game_state_updated':   h.onGameStateUpdated?.(p as GameState); break;
        case 'game_state_snapshot':  h.onGameStateSnapshot?.(p as GameState); break;
        case 'chat_message':         h.onChat?.(p as ChatMessage); break;
        case 'webrtc_offer':         h.onWebRTCOffer?.(p); break;
        case 'webrtc_answer':        h.onWebRTCAnswer?.(p); break;
        case 'webrtc_ice_candidate': h.onWebRTCIceCandidate?.(p); break;
        case 'webrtc_renegotiate':   h.onWebRTCRenegotiate?.(p); break;
        case 'player_kicked':        h.onPlayerKicked?.(p as { userId: string }); break;
        case 'panic_shutdown':       h.onPanicShutdown?.(p as { initiatedBy: string }); break;
        case 'player_joined':        h.onPlayerJoined?.(p); break;
        case 'player_left':          h.onPlayerLeft?.(p as { userId: string }); break;
        case 'ping':                 send({ type: 'pong' }); break;
        default: break;
      }
    };

    ws.onclose = () => {
      if (!mountedRef.current) return;
      wsRef.current = null;
      setStatus('reconnecting');

      const delay = RECONNECT_DELAYS[Math.min(retryCountRef.current, RECONNECT_DELAYS.length - 1)] ?? 30000;
      retryCountRef.current++;

      retryTimerRef.current = setTimeout(() => {
        if (mountedRef.current) void connect();
      }, delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [roomId, enabled, send]);

  useEffect(() => {
    mountedRef.current = true;
    if (enabled && roomId) void connect();

    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null; // prevent reconnect on unmount
        wsRef.current.close();
      }
      setStatus('disconnected');
    };
  }, [roomId, enabled, connect]);

  return { status, send, sendGameAction, sendChat };
}
