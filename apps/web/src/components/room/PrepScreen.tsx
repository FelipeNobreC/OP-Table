'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, Mic, MicOff, VideoOff, Play } from 'lucide-react';
import type { Room, Deck } from '@/lib/types';
import { Button } from '@/components/ui/Button';

interface PrepScreenProps {
  room: Room;
  myUserId: string;
  decks: Deck[];
  onReady: (params: { stream: MediaStream; deckId?: string | undefined }) => void;
}

export function PrepScreen({ room, myUserId, decks, onReady }: PrepScreenProps) {
  const videoRef         = useRef<HTMLVideoElement>(null);
  const streamRef        = useRef<MediaStream | null>(null);
  const [videoEnabled,   setVideoEnabled]   = useState(true);
  const [audioEnabled,   setAudioEnabled]   = useState(true);
  const [devices,        setDevices]         = useState<MediaDeviceInfo[]>([]);
  const [selectedCamId,  setSelectedCamId]  = useState('');
  const [selectedMicId,  setSelectedMicId]  = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState('');
  const [error,          setError]          = useState('');
  const [starting,       setStarting]       = useState(false);

  const startPreview = useCallback(async (videoDeviceId?: string, audioDeviceId?: string) => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoDeviceId ? { deviceId: { exact: videoDeviceId } } : true,
        audio: audioDeviceId ? { deviceId: { exact: audioDeviceId } } : true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera/microphone access denied');
    }
  }, []);

  useEffect(() => {
    void startPreview();
    navigator.mediaDevices.enumerateDevices().then((devs) => {
      setDevices(devs);
    });

    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function toggleVideo() {
    streamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !t.enabled; });
    setVideoEnabled((v) => !v);
  }

  function toggleAudio() {
    streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !t.enabled; });
    setAudioEnabled((a) => !a);
  }

  async function handleDeviceChange(videoId: string, audioId: string) {
    setSelectedCamId(videoId);
    setSelectedMicId(audioId);
    await startPreview(videoId || undefined, audioId || undefined);
  }

  async function handleReady() {
    if (!streamRef.current) { setError('Camera stream not ready'); return; }
    setStarting(true);
    const params: { stream: MediaStream; deckId?: string | undefined } = { stream: streamRef.current };
    if (selectedDeckId) params.deckId = selectedDeckId;
    onReady(params);
  }

  const videoCams = devices.filter((d) => d.kind === 'videoinput');
  const mics      = devices.filter((d) => d.kind === 'audioinput');

  const isHost   = room.hostId === myUserId;
  const opponent = room.players.find((p) => p.userId !== myUserId);

  return (
    <div className="min-h-screen bg-sea-dark flex items-center justify-center p-4">
      <div className="w-full max-w-2xl flex flex-col gap-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white">{room.name}</h1>
          <p className="text-white/40 mt-1">
            {opponent
              ? `vs ${opponent.nickname} — ${opponent.connected ? '✓ Connected' : '⌛ Waiting'}`
              : 'Waiting for opponent…'}
          </p>
        </div>

        {/* Camera preview */}
        <div className="relative rounded-2xl overflow-hidden bg-black aspect-video">
          <video
            ref={videoRef}
            muted
            playsInline
            className={`w-full h-full object-cover ${!videoEnabled ? 'opacity-0' : ''}`}
          />
          {!videoEnabled && (
            <div className="absolute inset-0 flex items-center justify-center">
              <VideoOff size={40} className="text-white/20" />
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-crimson-light text-sm text-center p-4">
              {error}
            </div>
          )}

          {/* Media controls */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-2">
            <button
              onClick={toggleVideo}
              className={`life-btn ${videoEnabled ? 'bg-white/20' : 'bg-crimson/50'}`}
            >
              {videoEnabled ? <Camera size={18} /> : <VideoOff size={18} />}
            </button>
            <button
              onClick={toggleAudio}
              className={`life-btn ${audioEnabled ? 'bg-white/20' : 'bg-crimson/50'}`}
            >
              {audioEnabled ? <Mic size={18} /> : <MicOff size={18} />}
            </button>
          </div>
        </div>

        {/* Device selectors */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/50 font-medium uppercase tracking-wider">Camera</label>
            <select
              value={selectedCamId}
              onChange={(e) => void handleDeviceChange(e.target.value, selectedMicId)}
              className="h-9 px-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-gold/40"
            >
              <option value="">Default</option>
              {videoCams.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>{d.label || `Camera ${d.deviceId.slice(0, 6)}`}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/50 font-medium uppercase tracking-wider">Microphone</label>
            <select
              value={selectedMicId}
              onChange={(e) => void handleDeviceChange(selectedCamId, e.target.value)}
              className="h-9 px-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-gold/40"
            >
              <option value="">Default</option>
              {mics.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>{d.label || `Mic ${d.deviceId.slice(0, 6)}`}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Deck selection */}
        {decks.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label className="text-xs text-white/50 font-medium uppercase tracking-wider">Deck (optional)</label>
            <select
              value={selectedDeckId}
              onChange={(e) => setSelectedDeckId(e.target.value)}
              className="h-9 px-3 rounded-xl bg-white/5 border border-white/15 text-white text-sm outline-none focus:ring-2 focus:ring-gold/40"
            >
              <option value="">No deck selected</option>
              {decks.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
        )}

        <Button
          variant="gold"
          size="lg"
          loading={starting}
          onClick={() => void handleReady()}
          className="w-full"
          disabled={!opponent && !isHost}
        >
          <Play size={18} />
          {isHost && room.players.length < 2 ? 'Waiting for opponent…' : 'Ready to Play'}
        </Button>

        {isHost && room.players.length >= 2 && (
          <p className="text-center text-xs text-white/30">
            As host you can start the game once both players are ready
          </p>
        )}
      </div>
    </div>
  );
}
