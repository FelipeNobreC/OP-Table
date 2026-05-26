'use client';

import { useState, useCallback } from 'react';
import { roomsApi } from '@/lib/api';
import type { ScanResult } from '@/lib/types';

export interface ScanRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function useScanner(roomId: string) {
  const [scanning,     setScanning]     = useState(false);
  const [result,       setResult]       = useState<ScanResult | null>(null);
  const [error,        setError]        = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<ScanResult['match']>(null);

  /**
   * Capture a region from a video element and send it to the scan API.
   * region is in *video element pixel coordinates* (clientX/Y relative to the video element).
   */
  const scanRegion = useCallback(
    async (videoEl: HTMLVideoElement, region: ScanRegion) => {
      setScanning(true);
      setError(null);
      setResult(null);

      try {
        const canvas = document.createElement('canvas');
        const scaleX = videoEl.videoWidth  / videoEl.clientWidth;
        const scaleY = videoEl.videoHeight / videoEl.clientHeight;

        const cropX = Math.round(region.x * scaleX);
        const cropY = Math.round(region.y * scaleY);
        const cropW = Math.round(region.width  * scaleX);
        const cropH = Math.round(region.height * scaleY);

        canvas.width  = Math.max(cropW, 1);
        canvas.height = Math.max(cropH, 1);

        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D not available');

        ctx.drawImage(videoEl, cropX, cropY, cropW, cropH, 0, 0, canvas.width, canvas.height);

        // Convert to base64 (without the data:image/jpeg;base64, prefix)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
        const base64  = dataUrl.split(',')[1] ?? '';

        const res = await roomsApi.scanBase64(roomId, base64);
        setResult(res.data);

        if (res.data.match && res.data.confidence >= 0.6) {
          setSelectedCard(res.data.match);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Scan failed');
      } finally {
        setScanning(false);
      }
    },
    [roomId],
  );

  const selectCandidate = useCallback((card: ScanResult['match']) => {
    setSelectedCard(card);
  }, []);

  const clearResult = useCallback(() => {
    setResult(null);
    setSelectedCard(null);
    setError(null);
  }, []);

  return {
    scanning,
    result,
    error,
    selectedCard,
    scanRegion,
    selectCandidate,
    clearResult,
  };
}
