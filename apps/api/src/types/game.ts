// ─── Authoritative game state (Step 7) ───────────────────────────────────────

export type GameStatus = 'active' | 'finished';

// ── Timer ─────────────────────────────────────────────────────────────────────

export interface GameTimer {
  startedAt: string;      // ISO — when the current timer started
  durationSeconds: number;
}

// ── Log ───────────────────────────────────────────────────────────────────────

export interface GameLogEntry {
  id: string;
  timestamp: string; // ISO
  authorId: string;
  text: string;
}

// ── Core state ────────────────────────────────────────────────────────────────

export interface GameState {
  roomId: string;
  /** Fixed player order: [offerer/host, answerer/guest]. Used to determine next-turn player. */
  playerIds: [string, string];
  status: GameStatus;
  /** userId of the player whose turn it currently is. */
  turnPlayerId: string;
  /** 1-indexed, incremented on each pass_turn. */
  turnNumber: number;
  /** Map from userId → life counter value (OPTCG starts at 5). */
  lifeCounters: Record<string, number>;
  /** Optional active timer (null when no timer is running). */
  timer: GameTimer | null;
  /** Append-only action log (capped at MAX_LOG_ENTRIES most recent entries). */
  log: GameLogEntry[];
  startedAt: string;  // ISO
  updatedAt: string;  // ISO
}

export const INITIAL_LIFE = 5;
export const MAX_LOG_ENTRIES = 200;
