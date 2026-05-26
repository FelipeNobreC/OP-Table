'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Save, ArrowLeft, Download, Upload } from 'lucide-react';
import { useCreateDeck, useUpdateDeck, useDeck } from '@/hooks/useDecks';
import { useCard } from '@/hooks/useCards';
import { Navbar } from '@/components/layout/Navbar';
import { CardSearch } from '@/components/decks/CardSearch';
import { DeckPanel } from '@/components/decks/DeckPanel';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import type { Card } from '@/lib/types';

interface DeckEntry { card: Card; quantity: number }

function parseDeckList(text: string): string[] {
  // Format: "N x CARD-NUMBER" or "N CARD-NUMBER" or "CARD-NUMBER"
  const regex = /^(?:(\d+)\s*x?\s*)?([A-Za-z][A-Za-z0-9]*-\d+)/gm;
  const numbers: string[] = [];
  let match;
  while ((match = regex.exec(text)) !== null) {
    const qty = parseInt(match[1] ?? '1', 10);
    const num = match[2] ?? '';
    for (let i = 0; i < qty; i++) numbers.push(num);
  }
  return numbers;
}

function exportDeckList(leader: Card | null, entries: DeckEntry[]): string {
  const lines: string[] = [];
  if (leader) lines.push(`1x ${leader.cardNumber} (Leader: ${leader.name})`);
  for (const { card, quantity } of entries) {
    lines.push(`${quantity}x ${card.cardNumber} ${card.name}`);
  }
  return lines.join('\n');
}

export default function DeckBuilderPage() {
  const router = useRouter();
  const params = useSearchParams();
  const editId  = params.get('id') ?? undefined;
  const cloneId = params.get('clone') ?? undefined;
  const loadId  = editId ?? cloneId;

  const { data: existingDeck, isLoading: loadingDeck } = useDeck(loadId ?? '');

  const [deckName,   setDeckName]   = useState('New Deck');
  const [leaderId,   setLeaderId]   = useState<string | null>(null);
  const [entries,    setEntries]    = useState<DeckEntry[]>([]);
  const [initialized, setInit]      = useState(false);
  const [importText, setImportText] = useState('');
  const [showImport, setShowImport] = useState(false);
  const [saving, setSaving]         = useState(false);
  const [error, setError]           = useState('');

  // Fetch leader card for display
  const { data: leaderCard } = useCard(leaderId ?? '');

  const createDeck = useCreateDeck();
  const updateDeck = useUpdateDeck(editId ?? '');

  // Initialize from existing deck
  useEffect(() => {
    if (!existingDeck || initialized) return;
    setDeckName(cloneId ? `${existingDeck.name} (Copy)` : existingDeck.name);
    setLeaderId(existingDeck.leaderCardId);
    // We don't have the full card objects yet — we'll build entries lazily
    setInit(true);
  }, [existingDeck, initialized, cloneId]);

  const addCard = useCallback((card: Card) => {
    if (card.type === 'LEADER') {
      setLeaderId(card.id);
      return;
    }

    setEntries((prev) => {
      const existing = prev.find((e) => e.card.id === card.id);
      if (existing) {
        if (existing.quantity >= 4) return prev;
        return prev.map((e) => e.card.id === card.id ? { ...e, quantity: e.quantity + 1 } : e);
      }
      return [...prev, { card, quantity: 1 }];
    });
  }, []);

  const removeCard = useCallback((cardId: string) => {
    setEntries((prev) => prev.filter((e) => e.card.id !== cardId));
  }, []);

  const changeQty = useCallback((cardId: string, delta: number) => {
    setEntries((prev) =>
      prev.map((e) => {
        if (e.card.id !== cardId) return e;
        const next = e.quantity + delta;
        return { ...e, quantity: Math.max(1, Math.min(4, next)) };
      }),
    );
  }, []);

  function handleExport() {
    const text = exportDeckList(leaderCard ?? null, entries);
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${deckName.replace(/\s+/g, '_')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSave() {
    setError('');
    if (!leaderId) { setError('Select a Leader card first'); return; }
    const totalNonLeader = entries.reduce((s, e) => s + e.quantity, 0);
    if (totalNonLeader !== 50) { setError(`Deck must have exactly 50 non-leader cards (currently ${totalNonLeader})`); return; }
    if (!deckName.trim()) { setError('Give your deck a name'); return; }

    setSaving(true);
    try {
      const cards = entries.map((e) => ({ cardId: e.card.id, quantity: e.quantity }));
      if (editId) {
        await updateDeck.mutateAsync({ name: deckName, leaderCardId: leaderId, cards });
        router.push('/decks');
      } else {
        await createDeck.mutateAsync({ name: deckName, leaderCardId: leaderId, format: 'STANDARD', cards });
        router.push('/decks');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save deck');
    } finally {
      setSaving(false);
    }
  }

  if (loadId && loadingDeck) {
    return (
      <div className="min-h-screen flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center">
          <Spinner label="Loading deck…" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-sea-dark/80 border-b border-white/10 backdrop-blur-sm sticky top-14 z-40">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => router.push('/decks')}>
            <ArrowLeft size={14} />
            Decks
          </Button>
          <span className="text-white/20">|</span>
          <span className="text-sm font-semibold text-white">
            {editId ? 'Edit Deck' : cloneId ? 'Clone Deck' : 'New Deck'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setShowImport(!showImport)}>
            <Upload size={13} />
            Import
          </Button>
          <Button variant="secondary" size="sm" onClick={handleExport}>
            <Download size={13} />
            Export
          </Button>
          <Button variant="gold" size="sm" loading={saving} onClick={() => void handleSave()}>
            <Save size={13} />
            Save
          </Button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="mx-4 mt-3 px-4 py-2 bg-crimson/10 border border-crimson/20 rounded-xl text-sm text-crimson-light">
          {error}
        </div>
      )}

      {/* Import panel */}
      {showImport && (
        <div className="mx-4 mt-3 glass rounded-xl p-4 flex flex-col gap-3">
          <p className="text-xs text-white/60">Paste deck list (format: <code className="text-gold">4x OP01-001</code> or <code className="text-gold">OP01-001</code>)</p>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={6}
            className="w-full bg-white/5 border border-white/15 rounded-lg px-3 py-2 text-sm text-white font-mono resize-y outline-none focus:ring-2 focus:ring-gold/40"
            placeholder="4x OP01-001&#10;4x OP01-002&#10;…"
          />
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setShowImport(false)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                const numbers = parseDeckList(importText);
                // Note: without card data, we can only show card numbers
                // Full import would require fetching each card
                console.log('Parsed card numbers:', numbers);
                setShowImport(false);
              }}
            >
              Import (preview)
            </Button>
          </div>
        </div>
      )}

      {/* Main layout */}
      <div className="flex-1 flex gap-0 overflow-hidden min-h-0" style={{ height: 'calc(100vh - 8rem)' }}>
        {/* Card search — left panel */}
        <div className="flex-1 min-w-0 p-4 overflow-hidden flex flex-col">
          <CardSearch onSelect={addCard} />
        </div>

        {/* Divider */}
        <div className="w-px bg-white/10 shrink-0" />

        {/* Deck panel — right panel */}
        <div className="w-80 shrink-0 overflow-hidden flex flex-col">
          <DeckPanel
            name={deckName}
            onNameChange={setDeckName}
            leader={leaderCard ?? null}
            cards={entries}
            onRemoveCard={removeCard}
            onChangeQty={changeQty}
          />
        </div>
      </div>
    </div>
  );
}
