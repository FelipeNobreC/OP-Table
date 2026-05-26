'use client';

import { useState, useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Timer, TimerOff } from 'lucide-react';
import type { GameState, GameAction } from '@/lib/types';

interface GameOverlayProps {
  gameState: GameState;
  myUserId: string;
  onAction: (action: GameAction) => void;
}

function LifeCounter({
  userId,
  nickname,
  life,
  isMine,
  isMyTurn,
  onSet,
}: {
  userId: string;
  nickname: string;
  life: number;
  isMine: boolean;
  isMyTurn: boolean;
  onSet: (userId: string, value: number) => void;
}) {
  return (
    <div className={`flex flex-col items-center gap-1 ${isMine ? 'order-2' : 'order-1'}`}>
      <span className={`text-xs font-medium ${isMyTurn ? 'text-gold' : 'text-white/50'}`}>
        {nickname}{isMyTurn && ' ⚔️'}
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onSet(userId, Math.max(0, life - 1))}
          className="life-btn"
          disabled={!isMine}
          aria-label="Decrease life"
        >
          <ChevronDown size={18} />
        </button>
        <span
          className={`text-3xl font-bold font-mono w-12 text-center ${
            life <= 1 ? 'text-crimson-light' : 'text-white'
          }`}
        >
          {life}
        </span>
        <button
          onClick={() => onSet(userId, Math.min(99, life + 1))}
          className="life-btn"
          disabled={!isMine}
          aria-label="Increase life"
        >
          <ChevronUp size={18} />
        </button>
      </div>
      <span className="text-[10px] text-white/30 uppercase tracking-wider">Life</span>
    </div>
  );
}

function TimerDisplay({ timer }: { timer: GameState['timer'] }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!timer?.startedAt) { setElapsed(0); return; }
    const start = new Date(timer.startedAt).getTime();
    const tick = () => setElapsed(Math.floor((Date.now() - start) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timer]);

  if (!timer) return null;

  const remaining = Math.max(0, timer.durationSeconds - elapsed);
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const urgent = remaining < 30;

  return (
    <span
      className={`font-mono text-lg font-bold tabular-nums ${
        urgent ? 'text-crimson-light animate-pulse' : 'text-white'
      }`}
    >
      {mm}:{ss}
    </span>
  );
}

export function GameOverlay({ gameState, myUserId, onAction }: GameOverlayProps) {
  const [playerIds] = useState(gameState.playerIds);
  const opponentId = playerIds.find((id) => id !== myUserId) ?? '';
  const isMyTurn   = gameState.turnPlayerId === myUserId;

  function handleSetLife(userId: string, value: number) {
    onAction({ type: 'set_life', userId, value });
  }

  function handlePassTurn() {
    onAction({ type: 'pass_turn' });
  }

  function handleStartTimer() {
    onAction({ type: 'start_timer', durationSeconds: 300 }); // 5 min
  }

  function handleStopTimer() {
    onAction({ type: 'stop_timer' });
  }

  return (
    <div className="absolute inset-x-0 bottom-0 p-3 pointer-events-none">
      <div className="glass rounded-2xl p-3 pointer-events-auto flex items-center justify-between gap-4">
        {/* Opponent life */}
        <LifeCounter
          userId={opponentId}
          nickname="Opponent"
          life={gameState.lifeCounters[opponentId] ?? 5}
          isMine={false}
          isMyTurn={!isMyTurn}
          onSet={handleSetLife}
        />

        {/* Center controls */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center gap-2">
            <TimerDisplay timer={gameState.timer} />
            <button
              onClick={gameState.timer ? handleStopTimer : handleStartTimer}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors text-white/60"
              title={gameState.timer ? 'Stop timer' : 'Start 5-min timer'}
            >
              {gameState.timer ? <TimerOff size={14} /> : <Timer size={14} />}
            </button>
          </div>

          <button
            onClick={handlePassTurn}
            disabled={!isMyTurn}
            className={[
              'px-5 py-2 rounded-xl text-sm font-bold transition-all',
              isMyTurn
                ? 'bg-gold text-sea-dark hover:bg-gold-light active:scale-95'
                : 'bg-white/10 text-white/30 cursor-not-allowed',
            ].join(' ')}
          >
            {isMyTurn ? '⚔️ Pass Turn' : 'Opponent\'s Turn'}
          </button>

          <span className="text-[10px] text-white/30">Turn {gameState.turnNumber}</span>
        </div>

        {/* My life */}
        <LifeCounter
          userId={myUserId}
          nickname="You"
          life={gameState.lifeCounters[myUserId] ?? 5}
          isMine={true}
          isMyTurn={isMyTurn}
          onSet={handleSetLife}
        />
      </div>
    </div>
  );
}
