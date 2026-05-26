'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useCreateRoom } from '@/hooks/useRooms';

interface CreateRoomModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (roomId: string) => void;
}

export function CreateRoomModal({ open, onClose, onCreated }: CreateRoomModalProps) {
  const [name, setName]       = useState('');
  const [format, setFormat]   = useState('STANDARD');
  const [error, setError]     = useState('');

  const createRoom = useCreateRoom();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!name.trim()) { setError('Room name is required'); return; }

    try {
      const res = await createRoom.mutateAsync({ name: name.trim(), format });
      onCreated(res.data.id);
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room');
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Create Room">
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
        <Input
          label="Room Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Luffy's Arena"
          maxLength={60}
          required
          autoFocus
        />

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-white/80">Format</label>
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            className="h-10 px-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-gold/40"
          >
            <option value="STANDARD">Standard</option>
          </select>
        </div>

        {error && (
          <p className="text-sm text-crimson-light bg-crimson/10 border border-crimson/20 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose} className="flex-1">
            Cancel
          </Button>
          <Button type="submit" variant="gold" loading={createRoom.isPending} className="flex-1">
            Create Room
          </Button>
        </div>
      </form>
    </Modal>
  );
}
