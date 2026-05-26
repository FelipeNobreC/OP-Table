import { Users, Clock, Wifi } from 'lucide-react';
import type { Room } from '@/lib/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface RoomCardProps {
  room: Room;
  currentUserId?: string;
  onJoin?: (room: Room) => void;
  onEnter?: (room: Room) => void;
  joinLoading?: boolean;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export function RoomCard({ room, currentUserId, onJoin, onEnter, joinLoading }: RoomCardProps) {
  const isMember = room.players.some((p) => p.userId === currentUserId);
  const isFull = room.players.length >= 2;
  const connectedCount = room.players.filter((p) => p.connected).length;

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3 hover:border-white/20 transition-all">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold text-white truncate">{room.name}</h3>
          <p className="text-xs text-white/40 flex items-center gap-1 mt-0.5">
            <Clock size={11} />
            {timeAgo(room.lastActivity)}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Badge variant={room.status === 'waiting' ? 'green' : room.status === 'playing' ? 'gold' : 'default'}>
            {room.status === 'waiting' ? 'Open' : room.status === 'playing' ? 'In Game' : 'Finished'}
          </Badge>
          <Badge>{room.format}</Badge>
        </div>
      </div>

      {/* Players */}
      <div className="flex items-center gap-2">
        <Users size={14} className="text-white/40 shrink-0" />
        <div className="flex gap-2 flex-wrap">
          {room.players.map((p) => (
            <span key={p.userId} className="flex items-center gap-1 text-sm text-white/80">
              {p.connected && <Wifi size={10} className="text-green-400" />}
              {p.nickname}
              {p.userId === room.hostId && <span className="text-gold text-xs">⚓</span>}
            </span>
          ))}
          {Array.from({ length: 2 - room.players.length }).map((_, i) => (
            <span key={i} className="text-sm text-white/20">Empty slot</span>
          ))}
        </div>
        <span className="ml-auto text-xs text-white/40 flex items-center gap-1 font-mono">
          <Wifi size={11} className="text-green-400/60" />
          {connectedCount}/{room.players.length}
        </span>
      </div>

      {/* Action */}
      {isMember ? (
        <Button
          size="sm"
          variant="gold"
          onClick={() => onEnter?.(room)}
          className="w-full"
        >
          Return to Room
        </Button>
      ) : room.status === 'waiting' && !isFull ? (
        <Button
          size="sm"
          variant="primary"
          loading={joinLoading}
          onClick={() => onJoin?.(room)}
          className="w-full"
        >
          Join Room
        </Button>
      ) : (
        <Button size="sm" variant="ghost" disabled className="w-full">
          {isFull ? 'Full' : 'Unavailable'}
        </Button>
      )}
    </div>
  );
}
