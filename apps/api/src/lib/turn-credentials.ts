// ─── Coturn REST API (use-auth-secret) credential generator ──────────────────
//
// Coturn's `use-auth-secret` mechanism produces time-limited credentials:
//
//   username = "<expiry_unix_ts>:<user_id>"
//   password = base64( HMAC-SHA1( secret, username ) )
//
// The TURN server accepts any username whose embedded expiry has not yet passed
// and whose HMAC-SHA1 matches the shared secret.
//
// References:
//   https://github.com/coturn/coturn/wiki/turnserver  (use-auth-secret section)
//   https://www.rfc-editor.org/rfc/rfc5389 (STUN / TURN auth)

import { createHmac } from 'crypto';

export interface TurnCredential {
  username: string;
  credential: string;
  ttl: number; // seconds until expiry
}

export interface IceServerConfig {
  urls: string[];
  username?: string | undefined;
  credential?: string | undefined;
}

export interface IceConfiguration {
  iceServers: IceServerConfig[];
  ttl: number;
}

/**
 * Generates a time-limited TURN credential pair for a specific user.
 *
 * @param userId    Opaque identifier embedded in the username (for logging).
 * @param secret    The `static-auth-secret` value from turnserver.conf.
 * @param ttlSeconds Validity window in seconds (default: 3 600 = 1 hour).
 */
export function generateTurnCredential(
  userId: string,
  secret: string,
  ttlSeconds = 3_600,
): TurnCredential {
  const expiry = Math.floor(Date.now() / 1000) + ttlSeconds;
  const username = `${expiry}:${userId}`;
  const credential = createHmac('sha1', secret).update(username).digest('base64');

  return { username, credential, ttl: ttlSeconds };
}

/**
 * Builds the full ICE server configuration to send to WebRTC clients.
 * Includes public STUN servers + the project's Coturn instance.
 */
export function buildIceConfiguration(userId: string): IceConfiguration {
  const secret = process.env['COTURN_SECRET'] ?? 'change_me_secret';
  const host = process.env['COTURN_HOST'] ?? 'localhost';
  const port = Number(process.env['COTURN_PORT'] ?? 3478);
  const tlsPort = Number(process.env['COTURN_TLS_PORT'] ?? 5349);
  const ttl = Number(process.env['TURN_CREDENTIAL_TTL'] ?? 3_600);

  const { username, credential } = generateTurnCredential(userId, secret, ttl);

  return {
    iceServers: [
      // Public STUN servers (no auth required)
      {
        urls: [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
        ],
      },
      // Our Coturn TURN server (authenticated with temporary credentials)
      {
        urls: [
          `turn:${host}:${port}?transport=udp`,
          `turn:${host}:${port}?transport=tcp`,
          `turns:${host}:${tlsPort}?transport=tcp`,
        ],
        username,
        credential,
      },
    ],
    ttl,
  };
}
