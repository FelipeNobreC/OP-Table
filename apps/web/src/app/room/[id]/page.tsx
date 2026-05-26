'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Wifi, WifiOff, Scan, MessageSquare, Flag, ArrowLeft,
  ChevronLeft, ChevronRight, Settings,
} from 'lucide-react';

import { useAuth } from '@/hooks/useAuth';
import { useRoomSocket } from '@/hooks/useRoomSocket';
import { useWebRTC } from '@/hooks/useWebRTC';
import { useGameState } from '@/hooks/useGameState';
import { useScanner } from '@/hooks/useScanner';
import { useMyDecks } from '@/hooks/useDecks';

import { roomsApi, profileApi, rtcApi } from '@/lib/api';
import type { Room, GameState, ChatMessage, GameLogEntry, GameAction } from '@/lib/types';

import { PrepScreen } from '@/components/room/PrepScreen';
import { VideoPanel } from '@/components/room/VideoPanel';
import { GameOverlay } from '@/components/room/GameOverlay';
import { ChatPanel } from '@/components/room/ChatPanel';
import { ScannerOverlay } from '@/components/room/ScannerOverlay';
import { CardInspector } from '@/components/room/CardInspector';
import { ModerationPanel } from '@/components/room/ModerationPanel';
import { Spinner } from '@/components/ui/Spinner';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

// ─────────────────────────────────────────────────────────────────────────────

type PanelTab = 'chat' | 'scanner' | 'moderation';

export default function RoomPage() {
  const params = useParams<{ id: string }>();
  const roomId = params.id;
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  // ── Initial room + profile fetch ──────────────────────────────────────────
  const { data: profile } = useQuery({
    queryKey: ['profile', 'me'],
    queryFn: () => profileApi.getMe(),
    enabled: !!user,
    select: (d) => d.data,
    retry: 1,
  });
  const { data: iceServersData } = useQuery({
    queryKey: ['ice-servers'],
    queryFn: () => rtcApi.getIceServers(),
    enabled: !!user,
    select: (d) => d.data,
  });
  const { data: decks } = useMyDecks();

  // ── Component state ────────────────────────────────────────────────────────
  const [room, setRoom]             = useState<Room | null>(null);
  const [roomLoading, setRoomLoading] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [localStream, setLocalStream]   = useState<MediaStream | null>(null);
  const [phase, setPhase]           = useState<'prep' | 'playing'>('prep');
  const [roleOfferer, setRoleOfferer]   = useState(false);
  const [panelOpen, setPanelOpen]   = useState(true);
  const [activeTab, setActiveTab]   = useState<PanelTab>('chat');
  const [scannerMode, setScannerMode] = useState(false);
  const [kicked, setKicked]         = useState(false);
  const [panicShutdown, setPanicShutdown] = useState(false);

  const localVideoRef  = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);

  const userId    = user?.id ?? '';
  const nickname  = profile?.nickname ?? 'You';
  const iceServers = iceServersData?.iceServers ?? [];

  // ── Game state ─────────────────────────────────────────────────────────────
  const { gameState, updateGameState, getLife, isMyTurn } = useGameState();

  // ── Scanner ───────────────────────────────────────────────────────────────
  const scanner = useScanner(roomId);

  // ── WebRTC ────────────────────────────────────────────────────────────────
  const wsRef = useRef<ReturnType<typeof useRoomSocket> | null>(null);

  const webrtc = useWebRTC({
    isOfferer: roleOfferer,
    iceServers,
    localStream,
    onSendOffer: (offer) => wsRef.current?.send({ type: 'webrtc_offer', payload: offer }),
    onSendAnswer: (ans)  => wsRef.current?.send({ type: 'webrtc_answer', payload: ans }),
    onSendIceCandidate: (cand) => wsRef.current?.send({ type: 'webrtc_ice_candidate', payload: cand }),
  });

  // Sync remote stream to video element
  useEffect(() => {
    const el = remoteVideoRef.current;
    if (!el || !webrtc.remoteStream) return;
    el.srcObject = webrtc.remoteStream;
    void el.play().catch(() => undefined);
  }, [webrtc.remoteStream]);

  // ── WebSocket ─────────────────────────────────────────────────────────────
  const ws = useRoomSocket({
    roomId,
    enabled: !!user && !kicked && !panicShutdown,

    onRoomUpdate: (updatedRoom) => {
      if (updatedRoom) setRoom(updatedRoom);
    },

    onGameStarted: ({ offerer, answerer }) => {
      const amOfferer = offerer === userId;
      setRoleOfferer(amOfferer);
      setPhase('playing');
      void webrtc.startCall();
    },

    onGameStateSnapshot: (state) => updateGameState(state as GameState),
    onGameStateUpdated:  (state) => updateGameState(state as GameState),

    onWebRTCOffer:         (p) => void webrtc.handleOffer(p),
    onWebRTCAnswer:        (p) => void webrtc.handleAnswer(p),
    onWebRTCIceCandidate:  (p) => void webrtc.handleIceCandidate(p),

    onChat: (msg) => {
      setChatMessages((prev) => [...prev, msg as ChatMessage]);
    },

    onPlayerKicked: ({ userId: kickedId }) => {
      if (kickedId === userId) setKicked(true);
    },

    onPanicShutdown: () => {
      setPanicShutdown(true);
    },
  });

  // Save ws ref for webrtc to use
  wsRef.current = ws;

  // ── Fetch initial room ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    roomsApi.get(roomId)
      .then((res) => {
        setRoom(res.data);
        if (res.data.status === 'playing') setPhase('playing');
      })
      .catch(() => router.push('/'))
      .finally(() => setRoomLoading(false));
  }, [roomId, user, router]);

  // ── Game action sender ─────────────────────────────────────────────────────
  const sendAction = useCallback((action: GameAction) => {
    ws.sendGameAction(action);
  }, [ws]);

  // ── Handle start game (host) ───────────────────────────────────────────────
  async function handleStartGame() {
    await roomsApi.start(roomId);
  }

  // ── Handle leave ──────────────────────────────────────────────────────────
  async function handleLeave() {
    await roomsApi.leave(roomId);
    router.push('/');
  }

  // ── Prep screen ready callback ─────────────────────────────────────────────
  function handlePrepReady({ stream }: { stream: MediaStream; deckId?: string | undefined }) {
    setLocalStream(stream);

    // Attach local preview
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      void localVideoRef.current.play();
    }

    // If host and room has 2 players → start game
    if (room?.hostId === userId && room.players.length >= 2) {
      void handleStartGame();
    }
  }

  // ── Scan region ────────────────────────────────────────────────────────────
  function handleScanRegion(region: import('@/hooks/useScanner').ScanRegion) {
    const videoEl = remoteVideoRef.current ?? localVideoRef.current;
    if (!videoEl) return;
    void scanner.scanRegion(videoEl, region);
    setActiveTab('scanner');
    setScannerMode(false);
  }

  // ── Derived values ─────────────────────────────────────────────────────────
  const opponent = room?.players.find((p) => p.userId !== userId);
  const myPlayer = room?.players.find((p) => p.userId === userId);

  // ── Early returns ──────────────────────────────────────────────────────────
  if (authLoading || roomLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-sea-dark">
        <Spinner size={32} label="Loading room…" />
      </div>
    );
  }

  if (kicked || panicShutdown) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-sea-dark flex-col gap-4 text-center p-8">
        <span className="text-5xl">{kicked ? '🚫' : '💥'}</span>
        <h1 className="text-2xl font-bold text-white">
          {kicked ? 'You have been removed from this room' : 'Room destroyed by emergency shutdown'}
        </h1>
        <Button variant="gold" onClick={() => router.push('/')}>
          Return to Lobby
        </Button>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-sea-dark">
        <div className="text-center">
          <p className="text-white/60 mb-4">Room not found</p>
          <Button variant="primary" onClick={() => router.push('/')}>Back to Lobby</Button>
        </div>
      </div>
    );
  }

  // ── Prep screen ────────────────────────────────────────────────────────────
  if (phase === 'prep' || !localStream) {
    return (
      <PrepScreen
        room={room}
        myUserId={userId}
        decks={decks ?? []}
        onReady={handlePrepReady}
      />
    );
  }

  // ── Game room layout ───────────────────────────────────────────────────────
  return (
    <div className="h-screen flex flex-col bg-sea-dark overflow-hidden">
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 h-11 bg-sea-dark/95 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => void handleLeave()}>
            <ArrowLeft size={14} />
            Leave
          </Button>
          <span className="text-sm font-semibold text-white truncate max-w-[160px]">{room.name}</span>
          <Badge variant={ws.status === 'connected' ? 'green' : 'red'} className="text-[10px]">
            {ws.status === 'connected' ? <Wifi size={9} className="mr-1" /> : <WifiOff size={9} className="mr-1" />}
            {ws.status}
          </Badge>
        </div>

        <div className="flex items-center gap-1">
          <Button
            variant={scannerMode ? 'gold' : 'ghost'}
            size="sm"
            onClick={() => setScannerMode((m) => !m)}
            title="Scanner mode"
          >
            <Scan size={14} />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setPanelOpen((o) => !o)}>
            {panelOpen ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </Button>
        </div>
      </div>

      {/* Main area */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Video area */}
        <div className="flex-1 relative flex flex-col gap-2 p-3 min-w-0">
          {/* Opponent video (main) */}
          <div className="relative flex-1 min-h-0">
            <VideoPanel
              ref={remoteVideoRef}
              stream={webrtc.remoteStream}
              label={opponent?.nickname ?? 'Opponent'}
              connected={opponent?.connected ?? false}
              className="w-full h-full"
            />

            {/* Scanner overlay on top of opponent video */}
            {scannerMode && (
              <ScannerOverlay
                videoRef={remoteVideoRef as React.RefObject<HTMLVideoElement>}
                onScanRegion={handleScanRegion}
                scanning={scanner.scanning}
              />
            )}

            {/* Game overlay (life counters + pass turn) */}
            {gameState && (
              <GameOverlay
                gameState={gameState}
                myUserId={userId}
                onAction={sendAction}
              />
            )}
          </div>

          {/* My video (small, bottom-right PiP) */}
          <div className="absolute bottom-16 right-6 w-32 sm:w-40 aspect-video z-10">
            <VideoPanel
              ref={localVideoRef}
              stream={localStream}
              label={nickname}
              muted
              mirrored
              connected={myPlayer?.connected ?? true}
              className="w-full h-full shadow-2xl border border-white/10"
            />
          </div>
        </div>

        {/* Side panel */}
        {panelOpen && (
          <div className="w-72 shrink-0 border-l border-white/10 flex flex-col bg-sea-dark">
            {/* Tabs */}
            <div className="flex border-b border-white/10">
              {([
                { id: 'chat', icon: MessageSquare, label: 'Chat' },
                { id: 'scanner', icon: Scan, label: 'Scan' },
                { id: 'moderation', icon: Flag, label: 'Report' },
              ] as const).map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  className={[
                    'flex-1 py-2 text-xs font-semibold flex flex-col items-center gap-0.5 transition-colors',
                    activeTab === id ? 'text-gold border-b-2 border-gold' : 'text-white/40 hover:text-white/70',
                  ].join(' ')}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </div>

            {/* Tab content */}
            <div className="flex-1 overflow-hidden min-h-0">
              {activeTab === 'chat' && (
                <ChatPanel
                  messages={chatMessages}
                  log={gameState?.log ?? []}
                  myUserId={userId}
                  onSend={(text) => ws.sendChat(text)}
                />
              )}

              {activeTab === 'scanner' && (
                <CardInspector
                  result={scanner.result}
                  selectedCard={scanner.selectedCard}
                  onSelectCandidate={scanner.selectCandidate}
                  onClose={() => {
                    scanner.clearResult();
                    setActiveTab('chat');
                  }}
                />
              )}

              {activeTab === 'moderation' && opponent && (
                <ModerationPanel
                  room={room}
                  myUserId={userId}
                  opponentId={opponent.userId}
                  opponentNickname={opponent.nickname}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
