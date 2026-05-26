'use client';

import { useState } from 'react';
import { Flag, UserX, UserMinus, AlertTriangle } from 'lucide-react';
import type { Room } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { moderationApi, roomsApi } from '@/lib/api';

interface ModerationPanelProps {
  room: Room;
  myUserId: string;
  opponentId: string;
  opponentNickname: string;
}

export function ModerationPanel({
  room,
  myUserId,
  opponentId,
  opponentNickname,
}: ModerationPanelProps) {
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason]         = useState('');
  const [reporting, setReporting]   = useState(false);
  const [reportDone, setReportDone] = useState(false);
  const [blocking,  setBlocking]    = useState(false);
  const [kicking,   setKicking]     = useState(false);
  const [panicLoading, setPanicLoading] = useState(false);
  const [error, setError]           = useState('');

  const isHost = room.hostId === myUserId;

  async function handleReport() {
    if (!reason.trim()) return;
    setReporting(true);
    setError('');
    try {
      await moderationApi.report({
        reportedUserId: opponentId,
        roomId: room.id,
        reason: reason.trim(),
      });
      setReportDone(true);
      setReportOpen(false);
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send report');
    } finally {
      setReporting(false);
    }
  }

  async function handleBlock() {
    if (!window.confirm(`Block ${opponentNickname}? They won't be able to join your rooms.`)) return;
    setBlocking(true);
    try {
      await moderationApi.block(opponentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to block user');
    } finally {
      setBlocking(false);
    }
  }

  async function handleKick() {
    if (!window.confirm(`Kick ${opponentNickname} from the room?`)) return;
    setKicking(true);
    try {
      await roomsApi.kick(room.id, opponentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to kick player');
    } finally {
      setKicking(false);
    }
  }

  async function handlePanic() {
    if (!window.confirm('Emergency shutdown: this will immediately destroy the room for both players. Continue?')) return;
    setPanicLoading(true);
    try {
      await roomsApi.panic(room.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trigger panic shutdown');
      setPanicLoading(false);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-2 p-3">
        <p className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-1">
          Moderation
        </p>

        {error && (
          <p className="text-xs text-crimson-light bg-crimson/10 rounded-lg px-2 py-1.5">{error}</p>
        )}

        {reportDone && (
          <p className="text-xs text-green-400 bg-green-500/10 rounded-lg px-2 py-1.5">
            ✓ Report submitted
          </p>
        )}

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setReportOpen(true)}
          className="justify-start gap-2 text-white/60 hover:text-white"
        >
          <Flag size={14} />
          Report {opponentNickname}
        </Button>

        <Button
          variant="ghost"
          size="sm"
          loading={blocking}
          onClick={() => void handleBlock()}
          className="justify-start gap-2 text-white/60 hover:text-white"
        >
          <UserX size={14} />
          Block {opponentNickname}
        </Button>

        {isHost && (
          <Button
            variant="ghost"
            size="sm"
            loading={kicking}
            onClick={() => void handleKick()}
            className="justify-start gap-2 text-white/60 hover:text-crimson-light"
          >
            <UserMinus size={14} />
            Kick {opponentNickname}
          </Button>
        )}

        <div className="h-px bg-white/10 my-1" />

        <Button
          variant="danger"
          size="sm"
          loading={panicLoading}
          onClick={() => void handlePanic()}
          className="justify-start gap-2"
        >
          <AlertTriangle size={14} />
          🚨 Panic Shutdown
        </Button>
        <p className="text-[10px] text-white/20 px-1">
          Immediately destroys the room for both players
        </p>
      </div>

      {/* Report modal */}
      <Modal open={reportOpen} onClose={() => setReportOpen(false)} title={`Report ${opponentNickname}`}>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-white/80">Reason</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Unsportsmanlike conduct, cheating, etc."
              className="h-10 px-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-gold/40"
              minLength={3}
              maxLength={200}
            />
          </div>
          {error && <p className="text-sm text-crimson-light">{error}</p>}
          <div className="flex gap-3">
            <Button variant="ghost" onClick={() => setReportOpen(false)} className="flex-1">
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={reporting}
              onClick={() => void handleReport()}
              disabled={reason.trim().length < 3}
              className="flex-1"
            >
              Submit Report
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
