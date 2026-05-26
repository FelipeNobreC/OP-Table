export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface RoomPlayer {
  userId: string;
  nickname: string;
  deckId?: string | undefined;
  connected: boolean;
}

export interface Room {
  id: string;
  hostId: string;
  name: string;
  format: string;
  status: RoomStatus;
  createdAt: string;     // ISO 8601
  lastActivity: string;  // ISO 8601
  players: RoomPlayer[];
  /** User IDs that have been kicked from this room — cannot rejoin. */
  kickedUserIds?: string[] | undefined;
}

// ─── WebSocket message protocol ───────────────────────────────────────────────

export type WsEventType =
  // ── Room lifecycle ────────────────────────────────────────────────────────
  | 'room_state_updated'
  | 'player_joined'
  | 'player_left'
  | 'game_started'        // payload: { offerer: userId, answerer: userId }
  // ── WebRTC signaling (Step 6) ─────────────────────────────────────────────
  | 'webrtc_offer'        // SDP offer  — relayed 1-to-1
  | 'webrtc_answer'       // SDP answer — relayed 1-to-1
  | 'webrtc_ice_candidate'// ICE candidate — relayed 1-to-1
  | 'webrtc_renegotiate'  // Camera/track change — triggers new offer/answer
  // ── Game state (Steps 7 & 9) ──────────────────────────────────────────────
  | 'game_action'          // client → server: { type: GameAction['type'], ...payload }
  | 'game_state_updated'
  | 'game_state_snapshot' // sent on reconnection — full state for UI re-sync
  // ── Moderation (Step 10) ─────────────────────────────────────────────────
  | 'player_kicked'       // host kicked the other player; payload: { userId }
  | 'panic_shutdown'      // emergency: room destroyed immediately
  // ── Utility ───────────────────────────────────────────────────────────────
  | 'chat_message'
  | 'ping'
  | 'pong'
  | 'error';

export interface WsMessage {
  type: WsEventType;
  payload?: unknown;
}
