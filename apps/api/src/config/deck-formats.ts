// ─── Deck format configuration ────────────────────────────────────────────────
//
// Parametrised rules allow new formats (future expansions, tournament rules, etc.)
// to be added without rewriting validation logic.

export interface DeckFormatRules {
  /** Number of cards required in the main deck (excluding the Leader). */
  mainDeckSize: number;
  /** Maximum copies of any single card_number allowed in the main deck. */
  maxCopiesPerCard: number;
  /** Whether every main-deck card must share at least one colour with the Leader. */
  requireColorMatch: boolean;
}

export const DECK_FORMAT_RULES: Record<string, DeckFormatRules> = {
  STANDARD: {
    mainDeckSize: 50,
    maxCopiesPerCard: 4,
    requireColorMatch: true,
  },
};
