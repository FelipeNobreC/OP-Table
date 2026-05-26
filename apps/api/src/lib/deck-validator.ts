// ─── Deck validation — isolated, pure, testable ───────────────────────────────
//
// This module contains NO I/O: it only receives already-fetched Prisma Card
// objects and returns a structured result. The service layer is responsible for
// fetching data and throwing errors; this function just applies the rules.

import type { Card } from '@prisma/client';
import { DECK_FORMAT_RULES } from '../config/deck-formats.js';

// ─── Public types ─────────────────────────────────────────────────────────────

export interface DeckCardEntry {
  card: Card;
  quantity: number;
}

export interface DeckValidationIssue {
  code: string;
  message: string;
}

export interface DeckValidationResult {
  valid: boolean;
  issues: DeckValidationIssue[];
}

// ─── Core function ────────────────────────────────────────────────────────────

/**
 * Validates a deck according to the rules of the given format.
 *
 * @param leader        The card designated as Leader (must have type LEADER).
 * @param mainDeckCards The non-Leader cards and their quantities.
 * @param format        Format key (default: "STANDARD").
 * @returns             `{ valid, issues }` — issues is empty when valid.
 */
export function validateDeck(
  leader: Card,
  mainDeckCards: DeckCardEntry[],
  format = 'STANDARD',
): DeckValidationResult {
  const rules = DECK_FORMAT_RULES[format];
  if (!rules) {
    return {
      valid: false,
      issues: [{ code: 'UNKNOWN_FORMAT', message: `Unknown deck format: "${format}"` }],
    };
  }

  const issues: DeckValidationIssue[] = [];

  // ── Rule 1: Leader card must have type LEADER ─────────────────────────────
  if (leader.type !== 'LEADER') {
    issues.push({
      code: 'INVALID_LEADER_TYPE',
      message: `Card ${leader.cardNumber} (${leader.name}) is not a LEADER — it has type ${leader.type}`,
    });
  }

  // ── Rule 2: Main deck must have exactly mainDeckSize cards ────────────────
  const totalCards = mainDeckCards.reduce((sum, e) => sum + e.quantity, 0);
  if (totalCards !== rules.mainDeckSize) {
    issues.push({
      code: 'INVALID_DECK_SIZE',
      message: `Main deck must contain exactly ${rules.mainDeckSize} cards (currently has ${totalCards})`,
    });
  }

  // ── Rule 3: Max copies per card_number ────────────────────────────────────
  const countByCardNumber = new Map<string, number>();
  for (const { card, quantity } of mainDeckCards) {
    countByCardNumber.set(card.cardNumber, (countByCardNumber.get(card.cardNumber) ?? 0) + quantity);
  }
  for (const [cardNumber, count] of countByCardNumber) {
    if (count > rules.maxCopiesPerCard) {
      issues.push({
        code: 'TOO_MANY_COPIES',
        message: `Card ${cardNumber} appears ${count} times — maximum is ${rules.maxCopiesPerCard}`,
      });
    }
  }

  // ── Rule 4: Colour matching ───────────────────────────────────────────────
  // Only applied when the leader itself is valid (otherwise colours are unknown)
  if (rules.requireColorMatch && leader.type === 'LEADER') {
    const leaderColors = new Set(leader.color);
    for (const { card } of mainDeckCards) {
      const hasMatch = card.color.some((c) => leaderColors.has(c));
      if (!hasMatch) {
        issues.push({
          code: 'COLOR_MISMATCH',
          message:
            `Card ${card.cardNumber} (${card.name}) has colors [${card.color.join(', ')}] ` +
            `which share no color with the Leader's [${leader.color.join(', ')}]`,
        });
      }
    }
  }

  return { valid: issues.length === 0, issues };
}
