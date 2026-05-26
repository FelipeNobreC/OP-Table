'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { Scan, X } from 'lucide-react';
import type { ScanRegion } from '@/hooks/useScanner';

interface ScannerOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onScanRegion: (region: ScanRegion) => void;
  scanning: boolean;
}

interface DragState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
}

export function ScannerOverlay({ videoRef, onScanRegion, scanning }: ScannerOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState>({
    startX: 0, startY: 0, currentX: 0, currentY: 0, active: false,
  });
  const [selection, setSelection] = useState<ScanRegion | null>(null);
  const [hint, setHint] = useState(true);

  function getRelativePos(e: React.MouseEvent | React.TouchEvent) {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const clientX = 'touches' in e ? e.touches[0]?.clientX ?? 0 : e.clientX;
    const clientY = 'touches' in e ? e.touches[0]?.clientY ?? 0 : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function onPointerDown(e: React.MouseEvent | React.TouchEvent) {
    const { x, y } = getRelativePos(e);
    setHint(false);
    setSelection(null);
    setDrag({ startX: x, startY: y, currentX: x, currentY: y, active: true });
  }

  function onPointerMove(e: React.MouseEvent | React.TouchEvent) {
    if (!drag.active) return;
    const { x, y } = getRelativePos(e);
    setDrag((d) => ({ ...d, currentX: x, currentY: y }));
  }

  function onPointerUp() {
    if (!drag.active) return;
    const x      = Math.min(drag.startX, drag.currentX);
    const y      = Math.min(drag.startY, drag.currentY);
    const width  = Math.abs(drag.currentX - drag.startX);
    const height = Math.abs(drag.currentY - drag.startY);

    setDrag((d) => ({ ...d, active: false }));

    if (width < 20 || height < 20) return; // too small

    const region: ScanRegion = { x, y, width, height };
    setSelection(region);
    onScanRegion(region);
  }

  // Selection rect dimensions
  const selLeft   = drag.active ? Math.min(drag.startX, drag.currentX) : (selection?.x ?? 0);
  const selTop    = drag.active ? Math.min(drag.startY, drag.currentY) : (selection?.y ?? 0);
  const selWidth  = drag.active ? Math.abs(drag.currentX - drag.startX) : (selection?.width ?? 0);
  const selHeight = drag.active ? Math.abs(drag.currentY - drag.startY) : (selection?.height ?? 0);
  const showRect  = drag.active || (selection !== null);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 cursor-crosshair select-none"
      onMouseDown={onPointerDown}
      onMouseMove={onPointerMove}
      onMouseUp={onPointerUp}
      onTouchStart={onPointerDown}
      onTouchMove={onPointerMove}
      onTouchEnd={onPointerUp}
    >
      {/* Hint */}
      {hint && !scanning && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 glass px-3 py-1.5 rounded-full text-xs text-white/60 flex items-center gap-1.5 pointer-events-none">
          <Scan size={12} />
          Drag to scan a card
        </div>
      )}

      {/* Scanning indicator */}
      {scanning && (
        <div className="absolute inset-0 bg-gold/5 flex items-center justify-center pointer-events-none">
          <div className="glass px-4 py-2 rounded-xl flex items-center gap-2 text-sm text-white">
            <Scan size={16} className="animate-pulse text-gold" />
            Scanning…
          </div>
        </div>
      )}

      {/* Selection rectangle */}
      {showRect && (
        <div
          className="absolute border-2 border-gold bg-gold/10 pointer-events-none"
          style={{ left: selLeft, top: selTop, width: selWidth, height: selHeight }}
        >
          <div className="absolute -top-0.5 -left-0.5 w-3 h-3 border-t-2 border-l-2 border-gold" />
          <div className="absolute -top-0.5 -right-0.5 w-3 h-3 border-t-2 border-r-2 border-gold" />
          <div className="absolute -bottom-0.5 -left-0.5 w-3 h-3 border-b-2 border-l-2 border-gold" />
          <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 border-b-2 border-r-2 border-gold" />
        </div>
      )}
    </div>
  );
}
