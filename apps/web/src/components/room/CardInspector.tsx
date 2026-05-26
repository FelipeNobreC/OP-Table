'use client';

import { X, ExternalLink } from 'lucide-react';
import Image from 'next/image';
import type { ScanResult } from '@/lib/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useCardSearch } from '@/hooks/useCards';
import { useState } from 'react';

interface CardInspectorProps {
  result: ScanResult | null;
  selectedCard: ScanResult['match'];
  onSelectCandidate: (card: ScanResult['match']) => void;
  onClose: () => void;
}

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const pct = Math.round(confidence * 100);
  const variant = pct >= 80 ? 'green' : pct >= 50 ? 'gold' : 'red';
  return <Badge variant={variant}>{pct}% match</Badge>;
}

export function CardInspector({
  result,
  selectedCard,
  onSelectCandidate,
  onClose,
}: CardInspectorProps) {
  const [fallbackQ, setFallbackQ] = useState('');
  const { data: fallbackCards } = useCardSearch(fallbackQ);

  if (!result && !selectedCard) return null;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
        <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
          🔍 Card Inspector
        </h3>
        <button onClick={onClose} className="text-white/30 hover:text-white transition-colors">
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-4">
        {/* Main card display */}
        {selectedCard && (
          <div className="flex gap-3">
            <div className="relative w-24 shrink-0">
              <div className="aspect-[5/7] relative rounded-xl overflow-hidden bg-sea/50">
                {selectedCard.imageUrl ? (
                  <Image
                    src={selectedCard.imageUrl}
                    alt={selectedCard.name}
                    fill
                    className="object-cover"
                    sizes="96px"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white/20 text-xs font-mono p-1 text-center">
                    {selectedCard.cardNumber}
                  </div>
                )}
              </div>
            </div>
            <div className="flex-1 flex flex-col gap-1.5">
              <h4 className="font-bold text-white text-sm leading-tight">{selectedCard.name}</h4>
              <p className="text-xs text-white/40 font-mono">{selectedCard.cardNumber}</p>
              {result && <ConfidenceBadge confidence={result.confidence} />}
              <p className="text-xs text-white/30 capitalize">{result?.method?.replace(/_/g, ' ')}</p>
            </div>
          </div>
        )}

        {/* Candidates */}
        {result && result.candidates.length > 1 && (
          <div>
            <p className="text-xs text-white/40 uppercase tracking-wider mb-2 font-semibold">
              Other Candidates
            </p>
            <div className="flex flex-col gap-1.5">
              {result.candidates.slice(0, 3).map((c, i) => (
                <button
                  key={i}
                  onClick={() => onSelectCandidate(c.card)}
                  className={[
                    'flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors',
                    selectedCard?.id === c.card.id ? 'bg-gold/20 border border-gold/30' : 'hover:bg-white/5',
                  ].join(' ')}
                >
                  <div className="relative w-8 shrink-0">
                    <div className="aspect-[5/7] relative rounded overflow-hidden bg-sea/50">
                      {c.card.imageUrl && (
                        <Image src={c.card.imageUrl} alt={c.card.name} fill className="object-cover" sizes="32px" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-white/80 truncate">{c.card.name}</p>
                    <p className="text-[10px] text-white/30 font-mono">{c.card.cardNumber}</p>
                  </div>
                  <ConfidenceBadge confidence={c.confidence} />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Fallback text search */}
        <div>
          <p className="text-xs text-white/40 uppercase tracking-wider mb-2 font-semibold">
            Search by Name
          </p>
          <input
            type="text"
            value={fallbackQ}
            onChange={(e) => setFallbackQ(e.target.value)}
            placeholder="Type card name…"
            className="w-full h-8 px-3 rounded-xl bg-white/5 border border-white/10 text-white text-xs placeholder:text-white/20 outline-none focus:ring-1 focus:ring-gold/40"
          />
          {fallbackCards && fallbackCards.length > 0 && (
            <div className="mt-2 flex flex-col gap-1">
              {fallbackCards.slice(0, 5).map((card) => (
                <button
                  key={card.id}
                  onClick={() => onSelectCandidate({ id: card.id, cardNumber: card.cardNumber, name: card.name, imageUrl: card.imageUrlLocal, type: card.type, colors: card.color })}
                  className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-white/5 text-left"
                >
                  <div className="relative w-7 shrink-0">
                    <div className="aspect-[5/7] relative rounded overflow-hidden bg-sea/50">
                      {card.imageUrlLocal && (
                        <Image src={card.imageUrlLocal} alt={card.name} fill className="object-cover" sizes="28px" />
                      )}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-white/80 truncate">{card.name}</p>
                    <p className="text-[10px] text-white/30 font-mono">{card.cardNumber}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
