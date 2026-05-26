// ─── Pure game-state engine (no I/O) ─────────────────────────────────────────
//
// All functions are pure transformations: they receive the current state and an
// action, and return a new state.  Errors are returned as { error } rather than
// thrown so callers can handle them gracefully without try/catch overhead.

import { type GameState, type GameLogEntry, MAX_LOG_ENTRIES, type GameAction } from '../schemas/game.schema.js';

// ─── Public API ───────────────────────────────────────────────────────────────

export interface ApplyResult {
  nextState: GameState;
  error?: string;
}

/**
 * Applies a validated `GameAction` to the current state and returns the new state.
 * Never mutates the input state.
 */
export function applyAction(state: GameState, userId: string, action: GameAction): ApplyResult {
  if (state.status !== 'active') {
    return { nextState: state, error: 'Game is already finished' };
  }

  const now = new Date().toISOString();

  switch (action.type) {
    case 'set_life': {
      if (!state.playerIds.includes(action.targetPlayerId)) {
        return {
          nextState: state,
          error: `Player ${action.targetPlayerId} is not part of this game`,
        };
      }
      return {
        nextState: {
          ...state,
          lifeCounters: { ...state.lifeCounters, [action.targetPlayerId]: action.value },
          updatedAt: now,
        },
      };
    }

    case 'pass_turn': {
      if (userId !== state.turnPlayerId) {
        return { nextState: state, error: 'It is not your turn' };
      }
      const nextPlayerId = state.playerIds.find((id) => id !== state.turnPlayerId) ?? state.turnPlayerId;
      return {
        nextState: {
          ...state,
          turnPlayerId: nextPlayerId,
          turnNumber: state.turnNumber + 1,
          timer: null, // clear timer when turn changes
          updatedAt: now,
        },
      };
    }

    case 'add_log_entry': {
      const entry: GameLogEntry = {
        id: crypto.randomUUID(),
        timestamp: now,
        authorId: userId,
        text: action.text,
      };
      const log = [...state.log, entry];
      // Cap log size to prevent unbounded Redis growth
      const trimmedLog = log.length > MAX_LOG_ENTRIES ? log.slice(-MAX_LOG_ENTRIES) : log;
      return {
        nextState: { ...state, log: trimmedLog, updatedAt: now },
      };
    }

    case 'start_timer': {
      return {
        nextState: {
          ...state,
          timer: { startedAt: now, durationSeconds: action.durationSeconds },
          updatedAt: now,
        },
      };
    }

    case 'stop_timer': {
      return {
        nextState: { ...state, timer: null, updatedAt: now },
      };
    }
  }
}
