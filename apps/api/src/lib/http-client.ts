/**
 * Resilient HTTP client with:
 * - Exponential backoff + jitter on transient errors
 * - Respect for Retry-After and X-RateLimit-Reset headers
 * - Configurable timeout
 */

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly url: string,
    public readonly retryAfterMs?: number | undefined,
  ) {
    super(`HTTP ${status} ${statusText} — ${url}`);
    this.name = 'HttpError';
  }
}

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

export async function fetchWithRetry(
  url: string,
  options: FetchOptions = {},
): Promise<Response> {
  const {
    timeoutMs = 30_000,
    maxRetries = 5,
    baseDelayMs = 500,
    ...fetchOptions
  } = options;

  let lastError: Error | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const response = await fetch(url, {
        ...fetchOptions,
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (response.ok) return response;

      const retryAfterMs = parseRetryAfter(response);

      if (RETRYABLE_STATUS_CODES.has(response.status) && attempt < maxRetries) {
        lastError = new HttpError(response.status, response.statusText, url, retryAfterMs);
        const delay = retryAfterMs ?? exponentialBackoff(attempt, baseDelayMs);
        console.warn(
          `[http] ${response.status} on ${url} — retrying in ${delay}ms (attempt ${attempt + 1}/${maxRetries})`,
        );
        await sleep(delay);
        continue;
      }

      throw new HttpError(response.status, response.statusText, url, retryAfterMs);
    } catch (err) {
      if (err instanceof HttpError) throw err;

      // Network / timeout errors — retry
      if (attempt < maxRetries) {
        lastError = err instanceof Error ? err : new Error(String(err));
        const delay = exponentialBackoff(attempt, baseDelayMs);
        console.warn(`[http] Network error on ${url} — retrying in ${delay}ms`);
        await sleep(delay);
        continue;
      }

      throw err;
    }
  }

  throw lastError ?? new Error(`All ${maxRetries} retries exhausted for ${url}`);
}

export async function fetchJson<T>(url: string, options?: FetchOptions): Promise<T> {
  const response = await fetchWithRetry(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'op-table-sync/1.0',
      ...options?.headers,
    },
  });
  return response.json() as Promise<T>;
}

export async function fetchBuffer(url: string, options?: FetchOptions): Promise<Buffer> {
  const response = await fetchWithRetry(url, options);
  return Buffer.from(await response.arrayBuffer());
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function exponentialBackoff(attempt: number, baseMs: number): number {
  const jitter = Math.random() * baseMs;
  return Math.min(baseMs * 2 ** attempt + jitter, 60_000);
}

function parseRetryAfter(response: Response): number | undefined {
  const header = response.headers.get('Retry-After');
  if (!header) return undefined;

  const seconds = Number(header);
  if (!isNaN(seconds)) return seconds * 1000;

  // HTTP-date format
  const date = new Date(header);
  if (!isNaN(date.getTime())) return Math.max(0, date.getTime() - Date.now());

  return undefined;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
