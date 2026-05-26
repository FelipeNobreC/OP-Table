import fp from 'fastify-plugin';
import websocketPlugin from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';

export default fp(async function registerWebSocket(app: FastifyInstance) {
  await app.register(websocketPlugin, {
    options: {
      maxPayload: 1 * 1024 * 1024, // 1 MB
    },
  });
});
