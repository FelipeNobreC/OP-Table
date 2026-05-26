-- Enable pg_trgm extension for trigram-based full-text search
-- This allows fast ILIKE '%query%' on large tables
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN index on cards.name using trigrams
-- Dramatically speeds up: WHERE name ILIKE '%luffy%'
CREATE INDEX IF NOT EXISTS idx_cards_name_trgm
  ON cards USING GIN (name gin_trgm_ops);

-- GIN index on cards.effect_text for searching by ability text
CREATE INDEX IF NOT EXISTS idx_cards_effect_trgm
  ON cards USING GIN (effect_text gin_trgm_ops)
  WHERE effect_text IS NOT NULL;

-- Composite index for the cards listing endpoint filters
CREATE INDEX IF NOT EXISTS idx_cards_type_cost
  ON cards (type, cost)
  WHERE cost IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_cards_rarity
  ON cards (rarity);
