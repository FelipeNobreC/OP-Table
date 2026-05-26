'use client';

import { useRef, useEffect, forwardRef } from 'react';
import { MicOff, Wifi, WifiOff } from 'lucide-react';

interface VideoPanelProps {
  stream: MediaStream | null;
  label: string;
  muted?: boolean;
  connected?: boolean;
  mirrored?: boolean;
  className?: string;
}

export const VideoPanel = forwardRef<HTMLVideoElement, VideoPanelProps>(
  function VideoPanel({ stream, label, muted = false, connected = true, mirrored = false, className = '' }, ref) {
    const internalRef = useRef<HTMLVideoElement>(null);
    const videoRef = (ref as React.RefObject<HTMLVideoElement>) ?? internalRef;

    useEffect(() => {
      const el = videoRef.current;
      if (!el) return;
      el.srcObject = stream;
      if (stream) void el.play().catch(() => undefined);
    }, [stream, videoRef]);

    return (
      <div className={`relative rounded-2xl overflow-hidden bg-black ${className}`}>
        <video
          ref={videoRef}
          muted={muted}
          playsInline
          autoPlay
          className={`w-full h-full object-cover ${mirrored ? 'scale-x-[-1]' : ''} ${!stream ? 'opacity-30' : ''}`}
        />

        {/* Overlay: no stream */}
        {!stream && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/20">
            <WifiOff size={32} />
            <span className="text-sm">No video</span>
          </div>
        )}

        {/* Label */}
        <div className="absolute bottom-2 left-2 flex items-center gap-1.5 glass px-2 py-1 rounded-lg text-xs text-white">
          {connected ? (
            <Wifi size={11} className="text-green-400" />
          ) : (
            <MicOff size={11} className="text-white/30" />
          )}
          <span className="font-medium">{label}</span>
        </div>
      </div>
    );
  },
);
