"""
SQLAlchemy model for the `cards` table (mirrors the Prisma schema).
Read-only from the CV service perspective — writes are done by the Node API.
"""
from sqlalchemy import Column, String, Integer, DateTime, Text
from sqlalchemy.dialects.postgresql import JSONB, ARRAY as PG_ARRAY, ENUM
from app.database import Base


class Card(Base):
    __tablename__ = "cards"

    id = Column(String, primary_key=True)
    external_id = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)
    set_code = Column(String, nullable=False)
    card_number = Column(String, nullable=False)
    # color is a PostgreSQL array of enum values
    color = Column(PG_ARRAY(Text), nullable=False, default=[])
    type = Column(String, nullable=False)
    cost = Column(Integer, nullable=True)
    power = Column(Integer, nullable=True)
    counter = Column(Integer, nullable=True)
    rarity = Column(String, nullable=False)
    effect_text = Column(Text, nullable=True)
    image_url_local = Column(String, nullable=True)
    image_hash = Column(String, nullable=True)
    raw_json = Column(JSONB, nullable=False)
    synced_at = Column(DateTime, nullable=False)
