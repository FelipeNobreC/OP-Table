import { config } from 'dotenv';
import { resolve } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// Load .env.test if present, fall back to .env
config({ path: resolve(__dirname, '../../.env.test') });
config({ path: resolve(__dirname, '../../.env'), override: false });

// Ensure we're in test mode
process.env['NODE_ENV'] = 'test';

// Set a test JWT secret so tests don't require a real Supabase project
if (!process.env['SUPABASE_JWT_SECRET']) {
  process.env['SUPABASE_JWT_SECRET'] = 'test-jwt-secret-32-chars-minimum!!';
}
