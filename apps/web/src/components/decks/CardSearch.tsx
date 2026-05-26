'use client';

import { useState, useCallback } from 'react';
import { Search, X } from 'lucide-react';
import { useCardSearch } from '@/hooks/useCards';
import type { Card, CardType, CardColor } from '@/lib/types';
import Image from 'next/image';

const TYPE_OPTIONS: CardType[] = ['LEADER', 'CHARACTER', 'EVENT', 'STAGE'];
const COLOR_OPTIONS: CardColor[] = ['RED', 'GREEN', 'BLUE', 'PURPLE', 'BLACK', 'YELLOW'];

const COLOR_DOT: Record<CardColor, string> = {
  RED: 'bg-red-500',
  GREEN: 'bg-green-500',
  BLUE: 'bg-blue-500',
  PURPLE: 'bg-purple-500',
  BLACK: 'bg-gray-700',
  YELLOW: 'bg-yellow-400',
};

interface CardSearchProps {
  onSelect: (card: Card) => void;
  leaderOnly?: boolean;
}

export function CardSearch({ onSelect, leaderOnly = false }: CardSearchProps) {
  const [q, setQ]             = useState('');
  const [type, setType]       = useState<CardType | undefined>(leaderOnly ? 'LEADER' : undefined);
  const [color, setColor]     = useState<CardColor | undefined>();

  const searchParams: { type?: string; color?: string; limit?: number } = { limit: 24 };
  if (type) searchParams['type'] = type;
  if (color) searchParams['color'] = color;
  const { data: cards, isLoading } = useCardSearch(q, searchParams);

  const clear = useCallback(() => {
    setQ('');
    setType(leaderOnly ? 'LEADER' : undefined);
    setColor(undefined);
  }, [leaderOnly]);

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Search bar */}
      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search cards by name or number…"
          className="w-full h-9 pl-9 pr-8 rounded-xl bg-white/5 border border-white/15 text-white text-sm placeholder:text-white/30 outline-none focus:ring-2 focus:ring-gold/40"
        />
        {q && (
          <button
            onClick={clear}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-white/30 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* Filters */}
      {!leaderOnly && (
        <div className="flex flex-wrap gap-1.5">
          {TYPE_OPTIONS.map((t) => (
            <button
              key={t}
              onClick={() => setType(type === t ? undefined : t)}
              className={[
                'px-2 py-0.5 text-xs rounded-full border transition-all',
                type === t
                  ? 'bg-gold text-sea-dark border-gold font-semibold'
                  : 'bg-white/5 text-white/50 border-white/10 hover:border-white/20',
              ].join(' ')}
            >
              {t}
            </button>
          ))}
          <div className="h-4 w-px bg-white/10 self-center mx-1" />
          {COLOR_OPTIONS.map((c) => (
            <button
              key={c}
              onClick={() => setColor(color === c ? undefined : c)}
              title={c}
              className={[
                'w-5 h-5 rounded-full border-2 transition-all',
                COLOR_DOT[c],
                color === c ? 'border-white scale-110' : 'border-transparent opacity-60 hover:opacity-100',
              ].join(' ')}
            />
          ))}
        </div>
      )}

      {/* Results */}
      <div className="flex-1 overflow-y-auto">
        {q.length < 2 ? (
          <div className="text-center text-white/30 py-8 text-sm">
            Type at least 2 characters to search
          </div>
        ) : isLoading ? (
          <div className="text-center text-white/30 py-8 text-sm">Searching…</div>
        ) : !cards || cards.length === 0 ? (
          <div className="text-center text-white/30 py-8 text-sm">No cards found</div>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {cards.map((card) => (
              <CardTile key={card.id} card={card} onSelect={onSelect} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CardTile({ card, onSelect }: { card: Card; onSelect: (c: Card) => void }) {
  return (
    <button
      onClick={() => onSelect(card)}
      className="flex flex-col items-stretch rounded-lg overflow-hidden border border-white/10 hover:border-gold/40 hover:scale-[1.03] transition-all group"
    >
      <div className="relative aspect-[5/7] bg-sea/50">
        {card.imageUrlLocal ? (
          <Image
            src={card.imageUrlLocal}
            alt={card.name}
            fill
            className="object-cover"
            sizes="120px"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/10 text-xs font-mono">
            {card.cardNumber}
          </div>
        )}
      </div>
      <div className="px-1.5 py-1 bg-sea-dark/80">
        <p className="text-[10px] text-white/80 truncate leading-tight">{card.name}</p>
        <p className="text-[9px] text-white/30 font-mono">{card.cardNumber}</p>
      </div>
    </button>
  );
}
