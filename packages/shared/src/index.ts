// ─── Card types ──────────────────────────────────────────────────────────────

export type CardColor = 'RED' | 'GREEN' | 'BLUE' | 'PURPLE' | 'BLACK' | 'YELLOW';
export type CardType = 'LEADER' | 'CHARACTER' | 'EVENT' | 'STAGE';
export type CardRarity = 'COMMON' | 'UNCOMMON' | 'RARE' | 'SUPER_RARE' | 'SECRET_RARE' | 'LEADER' | 'PROMO';

export interface Card {
  id: string;
  externalId: string;
  name: string;
  setCode: string;
  cardNumber: string;
  color: CardColor[];
  type: CardType;
  cost: number | null;
  power: number | null;
  counter: number | null;
  rarity: CardRarity;
  effectText: string | null;
  imageUrlLocal: string | null;
  syncedAt: string;
}

export interface CardSet {
  code: string;
  name: string;
  releaseDate: string | null;
}

// ─── Deck types ───────────────────────────────────────────────────────────────

export type DeckFormat = 'STANDARD';

export interface DeckCard {
  cardId: string;
  quantity: number;
}

export interface Deck {
  id: string;
  ownerId: string;
  name: string;
  leaderCardId: string;
  format: DeckFormat;
  isPublic: boolean;
  cards: DeckCard[];
  createdAt: string;
  updatedAt: string;
}

export interface DeckStats {
  costCurve: Record<string, number>;
  colorDistribution: Record<CardColor, number>;
  typeCount: Record<CardType, number>;
  totalCards: number;
}

// ─── User / Profile types ─────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  createdAt: string;
}

export type MatchResult = 'WIN' | 'LOSS' | 'DRAW' | 'ABANDONED';

export interface MatchHistory {
  id: string;
  roomId: string;
  playerId: string;
  opponentId: string;
  result: MatchResult;
  deckId: string | null;
  durationSeconds: number | null;
  playedAt: string;
}

// ─── Room types ───────────────────────────────────────────────────────────────

export type RoomStatus = 'WAITING' | 'PLAYING' | 'FINISHED';

export interface RoomPlayer {
  userId: string;
  nickname: string;
  deckId: string | null;
  connected: boolean;
}

export interface Room {
  id: string;
  hostId: string;
  name: string;
  format: DeckFormat;
  status: RoomStatus;
  createdAt: string;
  players: RoomPlayer[];
  lastActivity: string;
}

// ─── WebSocket event types ────────────────────────────────────────────────────

export type WsEventType =
  | 'player_joined'
  | 'player_left'
  | 'room_state_updated'
  | 'game_started'
  | 'chat_message'
  | 'game_state_updated'
  | 'game_state_snapshot'
  | 'game_action'
  | 'webrtc_offer'
  | 'webrtc_answer'
  | 'webrtc_ice_candidate'
  | 'error'
  | 'ping'
  | 'pong';

export interface WsEvent<T = unknown> {
  type: WsEventType;
  payload: T;
  timestamp: string;
}

export interface ChatMessage {
  senderId: string;
  senderNickname: string;
  text: string;
  sentAt: string;
}

// ─── Game State types ─────────────────────────────────────────────────────────

export type GameStatus = 'WAITING' | 'IN_PROGRESS' | 'FINISHED' | 'ABANDONED';

export type GameActionType =
  | 'set_life'
  | 'pass_turn'
  | 'add_log_entry'
  | 'start_timer'
  | 'stop_timer'
  | 'end_game';

export interface GameLogEntry {
  id: string;
  type: GameActionType | 'system';
  authorId: string | null;
  message: string;
  timestamp: string;
}

export interface GameState {
  roomId: string;
  status: GameStatus;
  turnPlayerId: string | null;
  turnNumber: number;
  lifeCounters: Record<string, number>;
  gameLog: GameLogEntry[];
  turnTimer: {
    startedAt: string | null;
    durationSeconds: number | null;
  };
}

// ─── Scanner types ────────────────────────────────────────────────────────────

export type ScanMethod = 'phash' | 'ocr' | 'combined';

export interface ScanResult {
  cardId: string;
  name: string;
  imageUrl: string;
  confidence: number;
  method: ScanMethod;
  candidates?: Array<{
    cardId: string;
    name: string;
    imageUrl: string;
    confidence: number;
  }>;
}

// ─── API response wrapper ─────────────────────────────────────────────────────

export interface ApiResponse<T> {
  data: T;
  meta?: {
    cursor?: string;
    hasMore?: boolean;
    total?: number;
  };
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

// ─── Pagination ───────────────────────────────────────────────────────────────

export interface PaginationParams {
  cursor?: string;
  limit?: number;
}
