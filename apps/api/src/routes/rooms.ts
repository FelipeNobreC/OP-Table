import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { WebSocket } from 'ws';
import { prisma } from '../lib/prisma.js';
import { getRedisClient } from '../lib/redis.js';
import { RoomService } from '../services/room.service.js';
import { GameService } from '../services/game.service.js';
import { sendError, ForbiddenError } from '../lib/errors.js';
import {
  createRoomBodySchema,
  joinRoomBodySchema,
  listRoomsQuerySchema,
  roomParamsSchema,
} from '../schemas/room.schema.js';
import { endGameBodySchema } from '../schemas/game.schema.js';
import { kickBodySchema } from '../schemas/moderation.schema.js';
import type { SupabaseJwtPayload } from '../types/fastify.js';
import type { Room, WsMessage } from '../types/room.js';

// ─── In-memory WebSocket connection registry ──────────────────────────────────
// Map<roomId, Map<userId, WebSocket>>
// Process-local — multi-process deployments need Redis pub/sub (future).

const roomConnections = new Map<string, Map<string, WebSocket>>();

// ─── Reconnect timers ─────────────────────────────────────────────────────────
// When a player disconnects mid-game, we give them RECONNECT_TIMEOUT_MS to
// reconnect before calling abandonGame (marks game as finished).
// Key: `${roomId}:${userId}`

const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
const RECONNECT_TIMEOUT_MS = 60_000; // 60 seconds

function addConnection(roomId: string, userId: string, socket: WebSocket): void {
  if (!roomConnections.has(roomId)) {
    roomConnections.set(roomId, new Map());
  }
  roomConnections.get(roomId)!.set(userId, socket);
}

function removeConnection(roomId: string, userId: string): void {
  roomConnections.get(roomId)?.delete(userId);
  if (roomConnections.get(roomId)?.size === 0) {
    roomConnections.delete(roomId);
  }
}

function broadcastToRoom(roomId: string, message: WsMessage, excludeUserId?: string): void {
  const sockets = roomConnections.get(roomId);
  if (!sockets) return;
  const data = JSON.stringify(message);
  for (const [uid, ws] of sockets) {
    if (excludeUserId && uid === excludeUserId) continue;
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(data);
    }
  }
}

function sendToUser(roomId: string, userId: string, message: WsMessage): void {
  const ws = roomConnections.get(roomId)?.get(userId);
  if (ws && ws.readyState === 1 /* OPEN */) {
    ws.send(JSON.stringify(message));
  }
}

// ─── Serialization ────────────────────────────────────────────────────────────

function serializeRoom(room: Room) {
  return room; // Room is already a plain object — nothing to strip
}

// ─── Plugin ───────────────────────────────────────────────────────────────────

export default async function roomRoutes(app: FastifyInstance): Promise<void> {
  const redis = getRedisClient();
  const service = new RoomService(redis, prisma);
  const gameService = new GameService(redis, prisma);

  // ── WebSocket-aware authenticate (accepts ?token= query param too) ──────────
  async function wsAuthenticate(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    // 1. Standard Authorization: Bearer <token> header
    const authHeader = request.headers['authorization'];
    if (authHeader?.startsWith('Bearer ')) {
      try {
        await request.jwtVerify();
        request.authUser = request.user as SupabaseJwtPayload;
        return;
      } catch { /* fall through */ }
    }

    // 2. ?token= query param (browser WebSocket clients cannot set headers)
    const query = request.query as Record<string, string | undefined>;
    const token = query['token'];
    if (token) {
      try {
        const payload = app.jwt.verify<SupabaseJwtPayload>(token);
        request.authUser = payload;
        return;
      } catch { /* fall through */ }
    }

    return reply.status(401).send({
      error: { code: 'UNAUTHORIZED', message: 'Invalid or missing token' },
    });
  }

  // ── POST /api/rooms — create ────────────────────────────────────────────────
  app.post('/api/rooms', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const body = createRoomBodySchema.parse(request.body);
      const room = await service.createRoom(request.authUser.sub, body);
      return reply.code(201).send({ data: serializeRoom(room) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/rooms — list open rooms ───────────────────────────────────────
  app.get('/api/rooms', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const query = listRoomsQuerySchema.parse(request.query);
      const page = await service.listRooms(query);
      return reply.send({
        data: page.rooms.map(serializeRoom),
        meta: { cursor: page.nextCursor, hasMore: page.nextCursor !== null },
      });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── GET /api/rooms/:id — room detail ───────────────────────────────────────
  app.get('/api/rooms/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const room = await service.getRoom(id);
      return reply.send({ data: serializeRoom(room) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/rooms/:id/start — host starts the game ──────────────────────
  app.post('/api/rooms/:id/start', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const room = await service.startGame(request.authUser.sub, id);

      // Offerer = host, Answerer = the other player
      const answerer = room.players.find((p) => p.userId !== room.hostId);

      // Initialize authoritative game state in Redis (Step 7)
      const guestId = answerer?.userId;
      if (guestId) {
        const gameState = await gameService.initializeGame(id, [room.hostId, guestId]);
        broadcastToRoom(id, { type: 'game_state_snapshot', payload: gameState });
      }

      broadcastToRoom(id, {
        type: 'game_started',
        payload: { offerer: room.hostId, answerer: answerer?.userId ?? null },
      });
      broadcastToRoom(id, { type: 'room_state_updated', payload: serializeRoom(room) });

      return reply.send({ data: serializeRoom(room) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/rooms/:id/end — end the game ────────────────────────────────
  app.post('/api/rooms/:id/end', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const body = endGameBodySchema.parse(request.body);

      await gameService.endGame(id, request.authUser.sub, body);

      // Notify all connected players that the room is now finished
      try {
        const updatedRoom = await service.getRoom(id);
        broadcastToRoom(id, { type: 'room_state_updated', payload: serializeRoom(updatedRoom) });
      } catch {
        // Room may have been cleaned up — best effort
      }

      return reply.code(204).send();
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/rooms/:id/kick — host removes a player ─────────────────────
  app.post('/api/rooms/:id/kick', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const body = kickBodySchema.parse(request.body);
      const hostId = request.authUser.sub;

      const room = await service.kickPlayer(hostId, id, body.userId);

      // Notify the kicked player first (they need to know before room_state_updated)
      sendToUser(id, body.userId, {
        type: 'player_kicked',
        payload: { userId: body.userId },
      });

      // Close the kicked player's WebSocket connection
      const kickedSocket = roomConnections.get(id)?.get(body.userId);
      if (kickedSocket) kickedSocket.close(1008, 'Kicked from room');

      broadcastToRoom(id, { type: 'player_left', payload: { userId: body.userId } });
      broadcastToRoom(id, { type: 'room_state_updated', payload: serializeRoom(room) });

      request.log.info({ event: 'player_kicked', roomId: id, hostId, targetId: body.userId });

      return reply.code(204).send();
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/rooms/:id/panic — emergency shutdown ───────────────────────
  app.post('/api/rooms/:id/panic', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const userId = request.authUser.sub;

      const room = await service.getRoom(id);
      const isParticipant = room.players.some((p) => p.userId === userId);
      if (!isParticipant) throw new ForbiddenError('You are not in this room');

      // End the game if one is running (best-effort)
      await gameService.abandonGame(id, userId);

      // Notify all connected clients before destroying the room
      broadcastToRoom(id, { type: 'panic_shutdown', payload: { initiatedBy: userId } });
      broadcastToRoom(id, { type: 'room_state_updated', payload: null });

      request.log.warn({ event: 'panic_shutdown', roomId: id, userId });

      return reply.code(204).send();
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/rooms/:id/join ────────────────────────────────────────────────
  app.post('/api/rooms/:id/join', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const body = joinRoomBodySchema.parse(request.body);
      const room = await service.joinRoom(request.authUser.sub, id, body);

      // Notify existing connected players
      broadcastToRoom(id, { type: 'player_joined', payload: room.players.at(-1) }, request.authUser.sub);
      broadcastToRoom(id, { type: 'room_state_updated', payload: serializeRoom(room) });

      return reply.send({ data: serializeRoom(room) });
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── POST /api/rooms/:id/leave ───────────────────────────────────────────────
  app.post('/api/rooms/:id/leave', { preHandler: [app.authenticate] }, async (request, reply) => {
    try {
      const { id } = roomParamsSchema.parse(request.params);
      const userId = request.authUser.sub;

      const result = await service.leaveRoom(userId, id);

      if (result.destroyed) {
        broadcastToRoom(id, { type: 'room_state_updated', payload: null });
      } else if (result.room) {
        broadcastToRoom(id, { type: 'player_left', payload: { userId } });
        broadcastToRoom(id, { type: 'room_state_updated', payload: serializeRoom(result.room) });
      }

      return reply.code(204).send();
    } catch (err) {
      return sendError(reply, err);
    }
  });

  // ── WebSocket /ws/rooms/:id ─────────────────────────────────────────────────
  // Auth: Authorization: Bearer <jwt>  OR  ?token=<jwt>
  //
  // Server → Client events:
  //   room_state_updated  — room metadata changed
  //   player_joined / player_left
  //   game_started        — WebRTC offerer/answerer roles
  //   game_state_snapshot — full game state (on connect/reconnect while playing)
  //   game_state_updated  — incremental update after an action
  //   chat_message
  //   ping / pong
  //   error
  //
  // Client → Server events:
  //   ping → pong
  //   chat_message
  //   webrtc_offer / webrtc_answer / webrtc_ice_candidate / webrtc_renegotiate  (pure relay)
  //   game_action → game_state_updated broadcast
  app.get(
    '/ws/rooms/:id',
    { websocket: true, preHandler: [wsAuthenticate] },
    function wsHandler(socket: WebSocket, request: FastifyRequest) {
      const userId = request.authUser.sub;
      const params = request.params as { id: string };
      const roomId = params.id;

      // Cancel any pending reconnect timer for this user
      const timerKey = `${roomId}:${userId}`;
      const existingTimer = reconnectTimers.get(timerKey);
      if (existingTimer) {
        clearTimeout(existingTimer);
        reconnectTimers.delete(timerKey);
      }

      // Register socket in the room connection map
      addConnection(roomId, userId, socket);

      // Mark player as connected and send initial state
      service.setPlayerConnected(userId, roomId, true).then(async (room) => {
        if (!room) {
          socket.close(1008, 'Room not found');
          return;
        }
        sendToUser(roomId, userId, { type: 'room_state_updated', payload: serializeRoom(room) });
        broadcastToRoom(roomId, { type: 'room_state_updated', payload: serializeRoom(room) }, userId);

        // If game is already in progress, send the current game state snapshot
        if (room.status === 'playing') {
          const gameState = await gameService.getState(roomId);
          if (gameState) {
            sendToUser(roomId, userId, { type: 'game_state_snapshot', payload: gameState });
          }
        }
      }).catch(() => socket.close(1011, 'Internal error'));

      // ── Heartbeat ────────────────────────────────────────────────────────────
      const PING_INTERVAL_MS = 30_000;
      const pingTimer = setInterval(() => {
        if (socket.readyState === 1 /* OPEN */) {
          socket.ping(); // WS protocol ping frame
          // Application-level ping for browser clients (native WS doesn't expose pong)
          socket.send(JSON.stringify({ type: 'ping' } satisfies WsMessage));
        }
      }, PING_INTERVAL_MS);

      // ── Incoming messages ─────────────────────────────────────────────────
      socket.on('message', (rawData: Buffer | string) => {
        let msg: WsMessage;
        try {
          msg = JSON.parse(rawData.toString()) as WsMessage;
        } catch {
          socket.send(JSON.stringify({ type: 'error', payload: 'Invalid JSON' } satisfies WsMessage));
          return;
        }

        switch (msg.type) {
          case 'ping':
            socket.send(JSON.stringify({ type: 'pong' } satisfies WsMessage));
            break;

          case 'chat_message':
            broadcastToRoom(roomId, {
              type: 'chat_message',
              payload: {
                userId,
                message: (msg.payload as { message?: string } | undefined)?.message ?? '',
              },
            });
            break;

          // ── Game action (Step 7) ────────────────────────────────────────
          // Client sends { type: 'game_action', payload: GameAction }.
          // Server validates, applies to state, broadcasts game_state_updated.
          case 'game_action':
            gameService
              .applyAction(roomId, userId, (msg.payload as unknown) ?? {})
              .then((newState) => {
                broadcastToRoom(roomId, { type: 'game_state_updated', payload: newState });
              })
              .catch((err: unknown) => {
                const message = err instanceof Error ? err.message : 'Action failed';
                socket.send(
                  JSON.stringify({ type: 'error', payload: message } satisfies WsMessage),
                );
              });
            break;

          // ── WebRTC signaling relay (Step 6) ─────────────────────────────
          // The server is a pure relay — it forwards these events to the
          // OTHER player without inspecting SDP or ICE candidate contents.
          case 'webrtc_offer':
          case 'webrtc_answer':
          case 'webrtc_ice_candidate':
          case 'webrtc_renegotiate':
            broadcastToRoom(
              roomId,
              { type: msg.type, payload: { ...((msg.payload as object) ?? {}), from: userId } },
              userId, // exclude sender
            );
            break;

          default:
            break;
        }
      });

      // WS-level pong response → confirm client alive
      socket.on('pong', () => {
        service.setPlayerConnected(userId, roomId, true).catch(() => undefined);
      });

      // ── Disconnect ───────────────────────────────────────────────────────
      socket.on('close', () => {
        clearInterval(pingTimer);
        removeConnection(roomId, userId);

        service.setPlayerConnected(userId, roomId, false).then((room) => {
          if (!room) return;
          broadcastToRoom(roomId, { type: 'room_state_updated', payload: serializeRoom(room) });

          // If a game is in progress, start a reconnect timer.
          // If the player doesn't reconnect within RECONNECT_TIMEOUT_MS, abandon the game.
          if (room.status === 'playing') {
            const key = `${roomId}:${userId}`;
            // Clear any previous timer (shouldn't happen, but be safe)
            const prev = reconnectTimers.get(key);
            if (prev) clearTimeout(prev);

            const timer = setTimeout(() => {
              reconnectTimers.delete(key);
              gameService.abandonGame(roomId, userId).catch(() => undefined);
            }, RECONNECT_TIMEOUT_MS);

            reconnectTimers.set(key, timer);
          }
        }).catch(() => undefined);
      });

      socket.on('error', () => {
        clearInterval(pingTimer);
        removeConnection(roomId, userId);
      });
    },
  );
}
