'use client';

import { useRef, useState, useCallback, useEffect } from 'react';
import type { IceServer } from '@/lib/types';

interface UseWebRTCOptions {
  isOfferer: boolean;
  iceServers: IceServer[];
  localStream: MediaStream | null;
  onSendOffer: (offer: RTCSessionDescriptionInit) => void;
  onSendAnswer: (answer: RTCSessionDescriptionInit) => void;
  onSendIceCandidate: (candidate: RTCIceCandidate) => void;
}

export function useWebRTC({
  isOfferer,
  iceServers,
  localStream,
  onSendOffer,
  onSendAnswer,
  onSendIceCandidate,
}: UseWebRTCOptions) {
  const pcRef         = useRef<RTCPeerConnection | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [connected,    setConnected]    = useState(false);

  const createPeerConnection = useCallback(() => {
    const pc = new RTCPeerConnection({ iceServers: iceServers as RTCIceServer[] });
    pcRef.current = pc;

    const remote = new MediaStream();
    setRemoteStream(remote);

    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => remote.addTrack(track));
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        onSendIceCandidate(event.candidate);
      }
    };

    pc.oniceconnectionstatechange = () => {
      setConnected(pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed');
    };

    return pc;
  }, [iceServers, onSendIceCandidate]);

  // Add local tracks whenever localStream or pc changes
  useEffect(() => {
    const pc = pcRef.current;
    if (!pc || !localStream) return;

    const senders = pc.getSenders();
    localStream.getTracks().forEach((track) => {
      const existing = senders.find((s) => s.track?.kind === track.kind);
      if (existing) {
        void existing.replaceTrack(track);
      } else {
        pc.addTrack(track, localStream);
      }
    });
  }, [localStream]);

  /** Called when we receive game_started and know our role */
  const startCall = useCallback(async () => {
    const pc = createPeerConnection();

    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }

    if (isOfferer) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      onSendOffer(offer);
    }
  }, [createPeerConnection, isOfferer, localStream, onSendOffer]);

  /** Called when we receive a webrtc_offer from the remote peer */
  const handleOffer = useCallback(async (offerData: unknown) => {
    const pc = pcRef.current ?? createPeerConnection();
    if (localStream) {
      localStream.getTracks().forEach((track) => {
        if (!pc.getSenders().find((s) => s.track?.kind === track.kind)) {
          pc.addTrack(track, localStream);
        }
      });
    }

    const offer = new RTCSessionDescription(offerData as RTCSessionDescriptionInit);
    await pc.setRemoteDescription(offer);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    onSendAnswer(answer);
  }, [createPeerConnection, localStream, onSendAnswer]);

  /** Called when we receive a webrtc_answer from the remote peer */
  const handleAnswer = useCallback(async (answerData: unknown) => {
    const pc = pcRef.current;
    if (!pc) return;
    const answer = new RTCSessionDescription(answerData as RTCSessionDescriptionInit);
    await pc.setRemoteDescription(answer);
  }, []);

  /** Called when we receive a webrtc_ice_candidate from the remote peer */
  const handleIceCandidate = useCallback(async (candidateData: unknown) => {
    const pc = pcRef.current;
    if (!pc) return;
    try {
      const data = candidateData as { candidate?: RTCIceCandidateInit; from?: string };
      if (data.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      }
    } catch { /* stale candidates — ignore */ }
  }, []);

  /** Renegotiate (e.g. after adding a new track) */
  const renegotiate = useCallback(async (onSendRenegotiate: () => void) => {
    const pc = pcRef.current;
    if (!pc || !isOfferer) return;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    onSendRenegotiate();
    onSendOffer(offer);
  }, [isOfferer, onSendOffer]);

  const close = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    setRemoteStream(null);
    setConnected(false);
  }, []);

  useEffect(() => () => { close(); }, [close]);

  return {
    remoteStream,
    connected,
    startCall,
    handleOffer,
    handleAnswer,
    handleIceCandidate,
    renegotiate,
    close,
  };
}
