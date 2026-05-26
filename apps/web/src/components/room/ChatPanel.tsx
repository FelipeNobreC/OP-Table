'use client';

import { useState, useRef, useEffect } from 'react';
import { Send } from 'lucide-react';
import type { ChatMessage, GameLogEntry } from '@/lib/types';

type ChatItem =
  | { kind: 'chat'; msg: ChatMessage; at: number }
  | { kind: 'log';  entry: GameLogEntry; at: number };

interface ChatPanelProps {
  messages: ChatMessage[];
  log: GameLogEntry[];
  myUserId: string;
  onSend: (text: string) => void;
}

export function ChatPanel({ messages, log, myUserId, onSend }: ChatPanelProps) {
  const [text,        setText]     = useState('');
  const [tab,         setTab]      = useState<'chat' | 'log'>('chat');
  const bottomRef = useRef<HTMLDivElement>(null);

  // Merge and sort chat + log
  const feed: ChatItem[] = [
    ...messages.map((msg) => ({ kind: 'chat' as const, msg, at: 0 })),
    ...log.map((entry) => ({ kind: 'log' as const, entry, at: new Date(entry.timestamp).getTime() })),
  ].sort((a, b) => a.at - b.at);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, log.length]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  }

  const chatItems  = feed.filter((f) => f.kind === 'chat');
  const logItems   = feed.filter((f) => f.kind === 'log');
  const displayItems = tab === 'chat' ? chatItems : logItems;

  return (
    <div className="flex flex-col h-full">
      {/* Tabs */}
      <div className="flex border-b border-white/10">
        {(['chat', 'log'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={[
              'flex-1 py-2 text-xs font-semibold uppercase tracking-wider transition-colors',
              tab === t ? 'text-gold border-b-2 border-gold' : 'text-white/40 hover:text-white/70',
            ].join(' ')}
          >
            {t === 'chat' ? `Chat (${chatItems.length})` : `Log (${logItems.length})`}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 min-h-0">
        {displayItems.length === 0 ? (
          <p className="text-center text-white/20 text-xs py-4">
            {tab === 'chat' ? 'No messages yet…' : 'No game log yet…'}
          </p>
        ) : (
          displayItems.map((item, i) => {
            if (item.kind === 'chat') {
              const isMe = item.msg.userId === myUserId;
              return (
                <div key={i} className={`flex flex-col gap-0.5 ${isMe ? 'items-end' : 'items-start'}`}>
                  <span className="text-[10px] text-white/30 font-medium">
                    {isMe ? 'You' : 'Opponent'}
                  </span>
                  <span
                    className={[
                      'max-w-[85%] px-3 py-1.5 rounded-2xl text-sm break-words',
                      isMe ? 'bg-sea-light text-white rounded-br-sm' : 'bg-white/10 text-white/80 rounded-bl-sm',
                    ].join(' ')}
                  >
                    {item.msg.message}
                  </span>
                </div>
              );
            }
            return (
              <div key={i} className="text-[11px] text-white/50 italic text-center px-2 py-0.5">
                {item.entry.text}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      {tab === 'chat' && (
        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 p-2 border-t border-white/10"
        >
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type a message…"
            maxLength={200}
            className="flex-1 h-8 px-3 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-white/20 outline-none focus:ring-1 focus:ring-gold/40"
          />
          <button
            type="submit"
            disabled={!text.trim()}
            className="w-8 h-8 rounded-xl bg-gold/80 hover:bg-gold text-sea-dark flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Send size={14} />
          </button>
        </form>
      )}
    </div>
  );
}
