"""
URL-Import-Endpunkt für Rezeptmeister.
POST /import/url  – Fetcht eine Rezept-URL, extrahiert strukturierte Daten und gibt OcrResult zurück.
"""

import logging

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services.url_import_service import UrlImportError, fetch_and_parse

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Import"])
settings = get_settings()


class ImportUrlRequest(BaseModel):
    url: str = Field(max_length=2048)


@router.post("/url")
async def import_url(
    body: ImportUrlRequest,
    x_gemini_api_key: str | None = Header(None),
):
    """
    Importiert ein Rezept von einer externen URL.
    Versucht zunächst JSON-LD-Parsing; Fallback auf Gemini-Textextraktion.
    """
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")
    if not (body.url.startswith("https://") or body.url.startswith("http://")):
        raise HTTPException(status_code=400, detail="Ungültige URL.")

    try:
        result = await fetch_and_parse(body.url, x_gemini_api_key, settings.gemini_flash_model)
        return result
    except UrlImportError as e:
        # Kuratierte, für die Nutzerin bestimmte Meldung (Bezahlschranke,
        # Bot-Schutz, kein Rezept gefunden). Als Objekt zurückgeben, damit die
        # Next.js-Route sie von FastAPIs eigenen Validierungsfehlern (detail ist
        # dort eine Liste) unterscheiden und gezielt durchreichen kann.
        logger.info(f"URL-Import abgebrochen für {body.url!r}: {e.code}")
        raise HTTPException(
            status_code=422,
            detail={"code": e.code, "message": e.message},
        ) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        logger.error(f"URL-Import-Fehler für {body.url!r}: {type(e).__name__}: {e}")
        raise HTTPException(status_code=502, detail="Import fehlgeschlagen.") from None
