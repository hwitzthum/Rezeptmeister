"""
Pytest-Konfiguration für Rezeptmeister Backend.

Wenn asyncpg oder pgvector in der aktiven Python-Umgebung fehlen (z.B. wenn ein
systemweites Python statt des uv-venvs aktiv ist), werden die betroffenen Module
durch Minimal-Mocks ersetzt, BEVOR irgendein Test die App importiert.

Das erlaubt Route-Tests ohne eine echte Datenbankverbindung laufen zu lassen,
da alle Background-Tasks in den Tests ohnehin gemockt werden.
"""

import os
import sys
from unittest.mock import AsyncMock, MagicMock

# Muss >= 32 Zeichen sein, sonst lehnt der Validator in app.config (check_internal_secret)
# die Settings-Instanziierung ab und app.main kann nicht importiert werden.
TEST_INTERNAL_SECRET = "a" * 32

# Schon beim Sammeln setzen, nicht erst in der Fixture unten: Die Testmodule
# importieren app.* und pruefen die DB (requires_db), bevor eine Fixture laeuft.
# Ohne Wert scheiterte dort get_settings(). Lokal fiel das nicht auf, weil
# backend/.env den Wert liefert; in der CI wurden so alle DB-Tests still
# uebersprungen (gemessen 2026-11-30).
os.environ.setdefault("INTERNAL_SECRET", TEST_INTERNAL_SECRET)


def _make_mock_db_module() -> MagicMock:
    """Erstellt einen Minimal-Mock für app.database."""
    mock_session = MagicMock()
    mock_session.__aenter__ = AsyncMock(return_value=MagicMock())
    mock_session.__aexit__ = AsyncMock(return_value=None)

    mock_db = MagicMock()
    mock_db.AsyncSessionLocal = MagicMock(return_value=mock_session)
    mock_db.engine = MagicMock()
    mock_db.Base = MagicMock()
    return mock_db


def _make_mock_pgvector() -> None:
    """Mockt pgvector und pgvector.sqlalchemy wenn das Paket fehlt."""
    mock_pgvector = MagicMock()
    mock_pgvector_sqlalchemy = MagicMock()
    # Vector-Typ: gibt beim Aufruf mit (dims) eine MagicMock-Instanz zurück
    mock_pgvector_sqlalchemy.Vector = MagicMock(return_value=MagicMock())
    sys.modules.setdefault("pgvector", mock_pgvector)
    sys.modules.setdefault("pgvector.sqlalchemy", mock_pgvector_sqlalchemy)


# ── Abhängigkeiten prüfen und ggf. mocken ─────────────────────────────────────
# Läuft bei der Test-Sammlung, BEVOR test_*.py-Module importiert werden.

try:
    import asyncpg  # noqa: F401
except ImportError:
    if "app.database" not in sys.modules:
        sys.modules["app.database"] = _make_mock_db_module()

try:
    import pgvector  # noqa: F401
except ImportError:
    _make_mock_pgvector()


# ── Gemeinsame Test-Fixtures ───────────────────────────────────────────────────

# Die Importe stehen bewusst nach den Mocks oben: sie ziehen app.* nach und
# muessen die ersetzten Module vorfinden (E402 ist hier gewollt).
import pathlib  # noqa: E402

import pytest  # noqa: E402

# ── DB-Verfuegbarkeit fuer Integrationstests ──────────────────────────────────


def _database_available() -> bool:
    """
    True, wenn die PostgreSQL-Instanz aus DATABASE_URL antwortet.

    Nur Verbindungsfehler bedeuten «nicht erreichbar». Andere Fehler (etwa eine
    ungueltige Konfiguration) werden nicht geschluckt: sie liessen sonst alle
    DB-Tests still verschwinden, statt den Lauf scheitern zu lassen.
    """
    try:
        import asyncpg  # noqa: F401
    except ImportError:
        return False

    import asyncio

    from sqlalchemy import text
    from sqlalchemy.exc import DBAPIError

    from app.database import engine

    async def _ping() -> None:
        try:
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
        finally:
            # Verbindungen duerfen die Event-Loop dieses Checks nicht ueberleben.
            await engine.dispose()

    try:
        asyncio.run(_ping())
    except (OSError, DBAPIError):
        if os.environ.get("REQUIRE_DB") == "1":
            raise RuntimeError(
                "REQUIRE_DB=1, aber PostgreSQL ist nicht erreichbar (DATABASE_URL pruefen)."
            ) from None
        return False
    return True


requires_db = pytest.mark.skipif(
    not _database_available(),
    reason="PostgreSQL nicht erreichbar — DB-Integrationstests übersprungen.",
)


@pytest.fixture(autouse=True)
def _set_internal_secret(monkeypatch):
    """Setzt INTERNAL_SECRET fuer alle Tests, da die Middleware jetzt fail-closed ist."""
    monkeypatch.setenv("INTERNAL_SECRET", TEST_INTERNAL_SECRET)
    from app.config import get_settings
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture
def minimal_jpeg(tmp_path) -> pathlib.Path:
    """Minimale gültige JPEG-Datei (1×1 Pixel) für Bild-Tests."""
    jpeg_bytes = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"
    p = tmp_path / "test.jpg"
    p.write_bytes(jpeg_bytes)
    return p
