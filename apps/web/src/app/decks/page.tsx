'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Plus, Edit2, Trash2, Copy, Layers } from 'lucide-react';
import { useMyDecks, useDeleteDeck } from '@/hooks/useDecks';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Spinner } from '@/components/ui/Spinner';

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function DecksPage() {
  const router = useRouter();
  const { data: decks, isLoading } = useMyDecks();
  const deleteDeck = useDeleteDeck();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(id: string, name: string) {
    if (!window.confirm(`Delete deck "${name}"? This cannot be undone.`)) return;
    setDeletingId(id);
    try {
      await deleteDeck.mutateAsync(id);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      <main className="max-w-4xl mx-auto w-full px-4 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              <Layers size={22} className="text-gold" />
              My Decks
            </h1>
            <p className="text-sm text-white/40 mt-0.5">
              {decks?.length ?? 0} deck{(decks?.length ?? 0) !== 1 ? 's' : ''}
            </p>
          </div>
          <Button variant="gold" onClick={() => router.push('/decks/builder')}>
            <Plus size={14} />
            New Deck
          </Button>
        </div>

        {/* List */}
        {isLoading ? (
          <div className="flex justify-center py-20">
            <Spinner label="Loading decks…" />
          </div>
        ) : !decks || decks.length === 0 ? (
          <div className="flex flex-col items-center py-20 gap-4 text-center">
            <span className="text-5xl">🃏</span>
            <p className="text-white/60 text-lg font-medium">No decks yet</p>
            <p className="text-white/30 text-sm">Build your first deck to start playing</p>
            <Button variant="gold" onClick={() => router.push('/decks/builder')}>
              <Plus size={14} />
              Build a Deck
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {decks.map((deck) => (
              <div key={deck.id} className="glass rounded-2xl p-4 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-white truncate flex-1">{deck.name}</h3>
                  <Badge>{deck.format}</Badge>
                </div>

                <p className="text-xs text-white/40">
                  {deck.cards.reduce((s, c) => s + c.quantity, 0) + 1} cards · Updated {formatDate(deck.updatedAt)}
                </p>

                {deck.isPublic && <Badge variant="blue" className="self-start">Public</Badge>}

                <div className="flex gap-2 mt-auto">
                  <Link href={`/decks/builder?id=${deck.id}`} className="flex-1">
                    <Button variant="secondary" size="sm" className="w-full">
                      <Edit2 size={13} />
                      Edit
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Clone deck"
                    onClick={() => router.push(`/decks/builder?clone=${deck.id}`)}
                  >
                    <Copy size={13} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Delete deck"
                    loading={deletingId === deck.id}
                    onClick={() => void handleDelete(deck.id, deck.name)}
                    className="text-white/30 hover:text-crimson-light"
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
