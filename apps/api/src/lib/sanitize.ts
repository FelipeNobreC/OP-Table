/**
 * Text sanitization utilities.
 *
 * The API stores and transmits text from untrusted clients (nicknames, room
 * names, chat, log entries, report reasons). We strip HTML tags and control
 * characters before persisting to prevent XSS when the frontend renders the
 * text without escaping.
 *
 * Note: the frontend must still escape/encode values on render; this is a
 * defense-in-depth layer, not the only one.
 */

const HTML_TAG_RE = /<[^>]*>/g;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F]/g;

/**
 * Strip HTML tags and non-printable control characters from a string, then
 * trim surrounding whitespace.
 *
 * Usage in Zod schemas:
 *   z.string().min(1).max(200).trim().transform(sanitize)
 */
export function sanitize(text: string): string {
  return text.replace(HTML_TAG_RE, '').replace(CONTROL_CHARS_RE, '').trim();
}

/**
 * Sanitize and enforce a maximum length in one step (for fields validated
 * after transform, where max() runs before transform in Zod).
 */
export function sanitizeMax(max: number) {
  return (text: string) => sanitize(text).slice(0, max);
}
