// ─── API types (matching what the Fastify backend actually returns) ───────────

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface RoomPlayer {
  userId: string;
  nickname: string;
  deckId?: string;
  connected: boolean;
}

export interface Room {
  id: string;
  hostId: string;
  name: string;
  format: string;
  status: RoomStatus;
  createdAt: string;
  lastActivity: string;
  players: RoomPlayer[];
  kickedUserIds?: string[];
}

export interface UserProfile {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface MatchHistoryEntry {
  id: string;
  roomId: string;
  playerId: string;
  opponentId: string;
  opponentNickname?: string;
  result: 'WIN' | 'LOSS' | 'DRAW' | 'ABANDONED';
  deckId: string | null;
  durationSeconds: number | null;
  playedAt: string;
}

export type CardColor = 'RED' | 'GREEN' | 'BLUE' | 'PURPLE' | 'BLACK' | 'YELLOW';
export type CardType = 'LEADER' | 'CHARACTER' | 'EVENT' | 'STAGE';

export interface Card {
  id: string;
  name: string;
  cardNumber: string;
  setCode: string;
  color: CardColor[];
  type: CardType;
  cost: number | null;
  power: number | null;
  counter: number | null;
  rarity: string;
  effectText: string | null;
  imageUrlLocal: string | null;
}

export interface DeckCard {
  cardId: string;
  quantity: number;
}

export interface Deck {
  id: string;
  ownerId: string;
  name: string;
  leaderCardId: string;
  format: string;
  isPublic: boolean;
  cards: DeckCard[];
  createdAt: string;
  updatedAt: string;
}

// ─── Game state (from authoritative server) ───────────────────────────────────

export interface GameLogEntry {
  id: string;
  timestamp: string;
  authorId: string;
  text: string;
}

export interface GameTimer {
  startedAt: string;
  durationSeconds: number;
}

export interface GameState {
  roomId: string;
  playerIds: [string, string];
  status: 'active' | 'finished';
  turnPlayerId: string;
  turnNumber: number;
  lifeCounters: Record<string, number>;
  timer: GameTimer | null;
  log: GameLogEntry[];
  startedAt: string;
  updatedAt: string;
}

// ─── Game actions (sent via WebSocket) ───────────────────────────────────────

export type GameAction =
  | { type: 'set_life'; userId: string; value: number }
  | { type: 'pass_turn' }
  | { type: 'add_log_entry'; text: string }
  | { type: 'start_timer'; durationSeconds: number }
  | { type: 'stop_timer' };

// ─── WebSocket messages ───────────────────────────────────────────────────────

export type WsEventType =
  | 'room_state_updated'
  | 'player_joined'
  | 'player_left'
  | 'game_started'
  | 'webrtc_offer'
  | 'webrtc_answer'
  | 'webrtc_ice_candidate'
  | 'webrtc_renegotiate'
  | 'game_action'
  | 'game_state_updated'
  | 'game_state_snapshot'
  | 'player_kicked'
  | 'panic_shutdown'
  | 'chat_message'
  | 'ping'
  | 'pong'
  | 'error';

export interface WsMessage {
  type: WsEventType;
  payload?: unknown;
}

export interface ChatMessage {
  userId: string;
  message: string;
}

// ─── Scanner ──────────────────────────────────────────────────────────────────

export type ScanMethod = 'cv_phash' | 'cv_ocr' | 'cv_combined' | 'cv_low_confidence' | 'text_search' | 'cv_unavailable';

export interface ScanCard {
  id: string;
  cardNumber: string;
  name: string;
  imageUrl: string | null;
  type: string;
  colors: string[];
}

export interface ScanCandidate {
  card: ScanCard;
  confidence: number;
}

export interface ScanResult {
  match: ScanCard | null;
  confidence: number;
  method: ScanMethod;
  candidates: ScanCandidate[];
}

// ─── API responses ────────────────────────────────────────────────────────────

export interface ApiResponse<T> {
  data: T;
  meta?: {
    cursor?: string | null;
    hasMore?: boolean;
    total?: number;
  };
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

// ─── ICE servers ─────────────────────────────────────────────────────────────

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServersResponse {
  iceServers: IceServer[];
  ttl: number;
}
