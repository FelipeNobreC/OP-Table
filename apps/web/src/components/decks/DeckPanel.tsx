'use client';

import { Minus, Plus, Trash2, Crown } from 'lucide-react';
import type { Card, DeckCard } from '@/lib/types';
import { CostCurve } from './CostCurve';

interface DeckPanelProps {
  name: string;
  onNameChange: (name: string) => void;
  leader: Card | null;
  cards: Array<{ card: Card; quantity: number }>;
  onRemoveCard: (cardId: string) => void;
  onChangeQty: (cardId: string, delta: number) => void;
}

const MAX_COPIES = 4;
const DECK_SIZE  = 50;

function computeCostCurve(entries: Array<{ card: Card; quantity: number }>): Record<string, number> {
  const curve: Record<string, number> = {};
  for (const { card, quantity } of entries) {
    if (card.cost !== null) {
      const key = String(Math.min(card.cost, 10));
      curve[key] = (curve[key] ?? 0) + quantity;
    }
  }
  return curve;
}

export function DeckPanel({
  name,
  onNameChange,
  leader,
  cards,
  onRemoveCard,
  onChangeQty,
}: DeckPanelProps) {
  const totalNonLeader = cards.reduce((s, e) => s + e.quantity, 0);
  const total = totalNonLeader + (leader ? 1 : 0);
  const isValid = !!leader && totalNonLeader === DECK_SIZE;
  const costCurve = computeCostCurve(cards);

  return (
    <div className="flex flex-col h-full gap-4 p-4">
      {/* Deck name */}
      <input
        type="text"
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        placeholder="Deck name…"
        className="h-9 px-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm font-semibold placeholder:text-white/30 outline-none focus:ring-2 focus:ring-gold/40"
        maxLength={100}
      />

      {/* Summary */}
      <div className="flex items-center gap-2">
        <span
          className={[
            'text-sm font-mono font-bold',
            isValid ? 'text-green-400' : totalNonLeader > DECK_SIZE ? 'text-crimson-light' : 'text-white/60',
          ].join(' ')}
        >
          {totalNonLeader}/{DECK_SIZE}
        </span>
        <span className="text-xs text-white/30">non-leader cards</span>
        {isValid && <span className="ml-auto text-xs text-green-400 font-semibold">✓ Valid</span>}
        {totalNonLeader > DECK_SIZE && (
          <span className="ml-auto text-xs text-crimson-light font-semibold">Too many cards</span>
        )}
      </div>

      {/* Leader slot */}
      <div className="glass rounded-xl p-3">
        <p className="text-[10px] font-semibold text-gold/70 uppercase tracking-wider mb-2 flex items-center gap-1.5">
          <Crown size={10} />
          Leader
        </p>
        {leader ? (
          <div className="flex items-center gap-2">
            <span className="text-sm text-white font-medium truncate">{leader.name}</span>
            <span className="text-xs text-white/30 font-mono ml-auto">{leader.cardNumber}</span>
          </div>
        ) : (
          <p className="text-xs text-white/30">No leader selected — search for a LEADER card</p>
        )}
      </div>

      {/* Cost curve */}
      {cards.length > 0 && <CostCurve costCurve={costCurve} />}

      {/* Card list */}
      <div className="flex-1 overflow-y-auto flex flex-col gap-1 min-h-0">
        {cards.length === 0 ? (
          <p className="text-xs text-white/30 text-center py-4">
            Click cards from the search to add them here
          </p>
        ) : (
          cards.map(({ card, quantity }) => (
            <div
              key={card.id}
              className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-white/5"
            >
              <div className="flex items-center gap-1 shrink-0">
                <button
                  onClick={() => onChangeQty(card.id, -1)}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                  disabled={quantity <= 1}
                >
                  <Minus size={10} />
                </button>
                <span className="w-5 text-center text-sm font-mono text-white font-bold">
                  {quantity}
                </span>
                <button
                  onClick={() => onChangeQty(card.id, +1)}
                  className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                  disabled={quantity >= MAX_COPIES}
                >
                  <Plus size={10} />
                </button>
              </div>

              <span className="flex-1 text-sm text-white/80 truncate">{card.name}</span>

              {card.cost !== null && (
                <span className="text-xs text-white/30 font-mono shrink-0">{card.cost}</span>
              )}

              <button
                onClick={() => onRemoveCard(card.id)}
                className="text-white/20 hover:text-crimson-light transition-colors shrink-0"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
