import uuid
from datetime import UTC, date, datetime

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    ARRAY,
    DECIMAL,
    Boolean,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    literal_column,
    text,
)
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import JSONB, TSVECTOR, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base

# Spiegel von db/init.sql (Produktion): die Modelle deklarieren auch die
# Indizes, sonst schlaegt "alembic revision --autogenerate" vor, sie zu
# loeschen. Die CI prueft das mit "alembic check".
FTS_EXPRESSION = (
    "setweight(to_tsvector('german', coalesce(title, '')), 'A') || "
    "setweight(to_tsvector('german', coalesce(description, '')), 'B') || "
    "setweight(to_tsvector('german', coalesce(instructions, '')), 'C')"
)


class Recipe(Base):
    __tablename__ = "recipes"
    __table_args__ = (
        Index("idx_recipes_user_id", "user_id"),
        Index("idx_recipes_category", "category"),
        Index("idx_recipes_is_favorite", "user_id", "is_favorite"),
        Index("idx_recipes_tags", "tags", postgresql_using="gin"),
        Index("idx_recipes_fts", "fts_vector", postgresql_using="gin"),
        # halfvec-Cast umgeht das HNSW-Limit von 2000 Dimensionen.
        Index(
            "idx_recipes_embedding_hnsw",
            literal_column("(embedding::halfvec(3072))").label("embedding_halfvec"),
            postgresql_using="hnsw",
            postgresql_with={"m": 16, "ef_construction": 64},
            postgresql_ops={"embedding_halfvec": "halfvec_cosine_ops"},
        ),
        Index(
            "idx_recipes_title_norm_trgm",
            literal_column("rm_normalize(title)").label("title_norm"),
            postgresql_using="gin",
            postgresql_ops={"title_norm": "gin_trgm_ops"},
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    servings: Mapped[int] = mapped_column(Integer, nullable=False)
    prep_time_minutes: Mapped[int | None] = mapped_column(Integer)
    cook_time_minutes: Mapped[int | None] = mapped_column(Integer)
    total_time_minutes: Mapped[int | None] = mapped_column(Integer)
    difficulty: Mapped[str | None] = mapped_column(
        SAEnum("einfach", "mittel", "anspruchsvoll", name="recipe_difficulty")
    )
    source_type: Mapped[str] = mapped_column(
        SAEnum("manual", "image_ocr", "url_import", "ai_generated", "web_search", name="recipe_source_type"),
        default="manual",
        nullable=False,
    )
    source_url: Mapped[str | None] = mapped_column(Text)
    # use_alter: recipes und images verweisen gegenseitig aufeinander; ohne
    # ALTER-Schritt kann SQLAlchemy die Tabellen nicht sortieren (SAWarning).
    source_image_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "images.id", ondelete="SET NULL", use_alter=True, name="recipes_source_image_id_fkey"
        ),
    )
    cuisine: Mapped[str | None] = mapped_column(String(100))
    category: Mapped[str | None] = mapped_column(String(100))
    tags: Mapped[list[str] | None] = mapped_column(ARRAY(Text), default=list)
    is_favorite: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(3072))
    nutrition_info: Mapped[dict | None] = mapped_column(JSONB)
    # Von PostgreSQL berechnet; deferred, damit SELECTs den Vektor nicht laden.
    fts_vector: Mapped[str | None] = mapped_column(
        TSVECTOR, Computed(FTS_EXPRESSION, persisted=True), deferred=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), onupdate=lambda: datetime.now(UTC)
    )


class Ingredient(Base):
    __tablename__ = "ingredients"
    __table_args__ = (
        Index("idx_ingredients_recipe_id", "recipe_id"),
        Index("idx_ingredients_name_lower", text("lower(TRIM(BOTH FROM name))")),
        Index(
            "idx_ingredients_name_norm_trgm",
            literal_column("rm_normalize(name)").label("name_norm"),
            postgresql_using="gin",
            postgresql_ops={"name_norm": "gin_trgm_ops"},
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    recipe_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    amount: Mapped[float | None] = mapped_column(DECIMAL(10, 3))
    unit: Mapped[str | None] = mapped_column(String(50))
    group_name: Mapped[str | None] = mapped_column(String(255))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_optional: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class RecipeNote(Base):
    __tablename__ = "recipe_notes"
    __table_args__ = (Index("idx_recipe_notes_recipe_user", "recipe_id", "user_id"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    recipe_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    content: Mapped[str] = mapped_column(Text, nullable=False)
    note_type: Mapped[str] = mapped_column(
        SAEnum("tipp", "variation", "erinnerung", "bewertung", "allgemein", name="note_type"),
        default="allgemein",
        nullable=False,
    )
    rating: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(UTC), onupdate=lambda: datetime.now(UTC)
    )

class RecipeCookLog(Base):
    """Kochhistorie (Phase 21) — Spiegel von recipe_cook_logs in schema.ts."""

    __tablename__ = "recipe_cook_logs"
    __table_args__ = (
        Index("idx_recipe_cook_logs_recipe", "user_id", "recipe_id", "cooked_on"),
        Index("idx_recipe_cook_logs_user_date", "user_id", "cooked_on"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    recipe_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("recipes.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    cooked_on: Mapped[date] = mapped_column(Date, nullable=False)
    servings: Mapped[int | None] = mapped_column(Integer)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(UTC))
