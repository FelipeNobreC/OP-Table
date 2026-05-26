'use client';

import { useState, useCallback } from 'react';
import type { GameState, GameAction } from '@/lib/types';

export function useGameState(initialState?: GameState | null) {
  const [gameState, setGameState] = useState<GameState | null>(initialState ?? null);

  const updateGameState = useCallback((state: GameState) => {
    setGameState(state);
  }, []);

  /** Returns the life counter for a given userId */
  const getLife = useCallback(
    (userId: string): number => gameState?.lifeCounters[userId] ?? 5,
    [gameState],
  );

  /** Returns true if it's the given userId's turn */
  const isMyTurn = useCallback(
    (userId: string): boolean => gameState?.turnPlayerId === userId,
    [gameState],
  );

  /** Build a game_action payload for the WS */
  const buildAction = useCallback((action: GameAction): { type: 'game_action'; payload: GameAction } => ({
    type: 'game_action',
    payload: action,
  }), []);

  return { gameState, updateGameState, getLife, isMyTurn, buildAction };
}
