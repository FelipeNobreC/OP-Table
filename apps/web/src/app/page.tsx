'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, RefreshCw, Filter } from 'lucide-react';
import { useRooms, useJoinRoom } from '@/hooks/useRooms';
import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { profileApi } from '@/lib/api';
import { Navbar } from '@/components/layout/Navbar';
import { RoomCard } from '@/components/lobby/RoomCard';
import { CreateRoomModal } from '@/components/lobby/CreateRoomModal';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

export default function LobbyPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [createOpen, setCreateOpen] = useState(false);
  const [joiningId, setJoiningId]   = useState<string | null>(null);
  const [formatFilter, setFormatFilter] = useState<string | undefined>();

  const { data: rooms, isLoading, refetch, isFetching } = useRooms(formatFilter);
  const { data: profile } = useQuery({
    queryKey: ['profile', 'me'],
    queryFn: () => profileApi.getMe(),
    enabled: !!user,
    retry: 1,
  });

  const joinRoom = useJoinRoom();

  async function handleJoin(roomId: string) {
    setJoiningId(roomId);
    try {
      await joinRoom.mutateAsync({ id: roomId });
      router.push(`/room/${roomId}`);
    } catch (err) {
      console.error(err);
    } finally {
      setJoiningId(null);
    }
  }

  function handleCreated(roomId: string) {
    setCreateOpen(false);
    router.push(`/room/${roomId}`);
  }

  const userId = user?.id ?? '';

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-white flex items-center gap-2">
              ⚓ Lobby
              <Badge variant="default" className="text-white/50 text-xs">
                {isFetching ? <RefreshCw size={10} className="animate-spin inline mr-1" /> : null}
                auto-refresh 10s
              </Badge>
            </h1>
            {profile?.data && (
              <p className="text-sm text-white/40 mt-0.5">
                Welcome back, <span className="text-gold">{profile.data.nickname}</span>!
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refetch()}
              disabled={isFetching}
            >
              <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
              Refresh
            </Button>
            <Button variant="gold" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus size={14} />
              Create Room
            </Button>
          </div>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-2 mb-6 overflow-x-auto pb-1">
          <Filter size={14} className="text-white/40 shrink-0" />
          <span className="text-xs text-white/40 shrink-0">Format:</span>
          {[undefined, 'STANDARD'].map((f) => (
            <button
              key={f ?? 'all'}
              onClick={() => setFormatFilter(f)}
              className={[
                'px-3 py-1 rounded-full text-xs font-medium border transition-all shrink-0',
                formatFilter === f
                  ? 'bg-gold text-sea-dark border-gold'
                  : 'bg-white/5 text-white/60 border-white/10 hover:border-white/20',
              ].join(' ')}
            >
              {f ?? 'All'}
            </button>
          ))}
        </div>

        {/* Room list */}
        {isLoading ? (
          <div className="flex justify-center py-20">
            <Spinner label="Loading rooms…" />
          </div>
        ) : !rooms || rooms.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
            <span className="text-5xl">🏴‍☠️</span>
            <p className="text-white/60 text-lg font-medium">No open rooms right now</p>
            <p className="text-white/30 text-sm">Be the first to set sail!</p>
            <Button variant="gold" onClick={() => setCreateOpen(true)}>
              <Plus size={14} />
              Create a Room
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => (
              <RoomCard
                key={room.id}
                room={room}
                currentUserId={userId}
                joinLoading={joiningId === room.id}
                onJoin={(r) => void handleJoin(r.id)}
                onEnter={(r) => router.push(`/room/${r.id}`)}
              />
            ))}
          </div>
        )}
      </main>

      <CreateRoomModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
      />
    </div>
  );
}
