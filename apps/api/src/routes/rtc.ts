// ─── WebRTC / ICE server endpoint ─────────────────────────────────────────────
//
// Signaling flow (documented here for reference):
//
//  1. Host & Guest are both in the same room via WS (/ws/rooms/:id).
//  2. Host calls POST /api/rooms/:id/start  →  server broadcasts game_started
//     with { offerer: hostId, answerer: guestId }.
//  3. Both clients call GET /api/rtc/ice-servers to get STUN + TURN config.
//  4. Offerer (host):
//       a. Creates RTCPeerConnection with the ICE config.
//       b. Creates offer  →  sends { type: "webrtc_offer", payload: { sdp } } via WS.
//  5. Answerer (guest):
//       a. Receives webrtc_offer  →  sets remote description.
//       b. Creates answer  →  sends { type: "webrtc_answer", payload: { sdp } } via WS.
//  6. Offerer receives webrtc_answer  →  sets remote description.
//  7. Both sides exchange ICE candidates via { type: "webrtc_ice_candidate", payload: { candidate } }.
//  8. Connection established — media flows peer-to-peer.
//
//  Renegotiation (camera change mid-session):
//    - Player sends { type: "webrtc_renegotiate" } to signal intent.
//    - Both sides restart with a new offer/answer cycle (same steps 4–7).
//
//  The server is a pure relay for steps 4–7 — it never inspects SDP or ICE.

import type { FastifyInstance } from 'fastify';
import { sendError } from '../lib/errors.js';
import { buildIceConfiguration } from '../lib/turn-credentials.js';

export default async function rtcRoutes(app: FastifyInstance): Promise<void> {
  /**
   * GET /api/rtc/ice-servers
   *
   * Returns STUN + TURN ICE server configuration with temporary credentials.
   * Credentials are scoped to the authenticated user and expire after TTL seconds.
   *
   * Clients must call this endpoint every `ttl` seconds to refresh credentials
   * before restarting ICE (e.g. during renegotiation).
   */
  app.get('/rtc/ice-servers', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const config = buildIceConfiguration(request.authUser.sub);
      return reply.send({ data: config });
    } catch (err) {
      return sendError(reply, err);
    }
  });
}
