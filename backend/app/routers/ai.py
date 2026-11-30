"""
KI-Endpunkte für Rezeptmeister.

POST /ai/suggest          – 5 Rezeptvorschläge basierend auf Zutaten/Präferenzen
POST /ai/generate-recipe  – Vollständiges Rezept aus Vorschlag generieren
POST /ai/generate-image   – KI-Bild für ein Rezept generieren und speichern
POST /ai/scale-recipe     – Rezept auf Portionsgrösse skalieren (mit Gemini-Hinweisen)
POST /ai/nutrition        – Nährwertberechnung pro Portion
POST /ai/substitute       – Ersatz für eine fehlende Zutat (Phase 21)
POST /ai/plan-week        – KI-Wochenplan aus eigenen Rezepten (Phase 21)
"""

import asyncio
import io
import logging
import uuid
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import APIRouter, BackgroundTasks, Header, HTTPException
from google.genai import types
from PIL import Image as PilImage
from pydantic import BaseModel, Field
from sqlalchemy import exists, not_, select, update

from app.config import get_settings
from app.database import AsyncSessionLocal
from app.models.image import Image
from app.routers.embed import _bg_embed_image
from app.services._utils import get_gemini_client, map_gemini_error
from app.services.ai_service import generate_structured
from app.services.image_prompt_service import build_image_prompt
from app.services.ocr_service import OcrResult
from app.services.plan_week_service import (
    PlanWeekRequest,
    PlanWeekResponse,
    PlanWeekResult,
    build_plan_prompt,
    find_plan_issues,
    repair_plan,
)
from app.services.plan_week_service import (
    build_retry_prompt as build_plan_retry_prompt,
)
from app.services.substitution_service import (
    SubstituteRequest,
    SubstituteResponse,
    build_substitute_prompt,
    normalize_substitutes,
)
from app.services.suggestion_service import (
    SuggestRequest,
    SuggestResponse,
    build_retry_prompt,
    build_suggest_prompt,
    drop_unusable,
    find_quality_issues,
    normalize_suggestions,
)

logger = logging.getLogger(__name__)
router = APIRouter(tags=["AI"])
settings = get_settings()

# Fünf Vorschläge mit je acht Feldern sprengen die Vorgabe des Modells sonst
# mitten in der Antwort — abgeschnittenes JSON lässt sich nicht parsen. Die
# Denk-Token zählen mit, deshalb reichlich Luft.
SUGGEST_MAX_OUTPUT_TOKENS = 16384

# Vorschläge brauchen Einfallsreichtum und Regeltreue, keine tiefe Herleitung.
# Gemessen an derselben Anfrage: "low" 10 s mit fünf Vorschlägen, Vorgabe 40 s,
# "high" 51 s und eine leere Antwort, weil das Denken das Budget aufbrauchte.
SUGGEST_THINKING_LEVEL = "low"

# Nano Banana 2.1 denkt ohne Vorgabe auf "medium". Gemessen am selben
# Rezeptbild: Vorgabe 17.8 s und $0.043 (1194 Denk-Token), "minimal" 9.4 s und
# $0.034 bei gleicher Bildqualität. Langsamere Bilder reissen zudem die
# 30-s-Grenze des Next.js-Proxys, dessen Wiederholung ein zweites Bild erzeugt.
IMAGE_THINKING_LEVEL = "minimal"


def _process_generated_image(
    image_bytes: bytes, thumbnail_size: tuple[int, int]
) -> tuple[bytes, bytes, int, int, int]:
    """
    CPU-gebundene PIL-Verarbeitung: dekodiert das Bild und kodiert Original
    sowie 300×300-Thumbnail als WebP. Läuft via asyncio.to_thread im
    Thread-Pool, um den Event-Loop nicht zu blockieren.

    Gibt (orig_bytes, thumb_bytes, file_size, width, height) zurück.
    """
    img = PilImage.open(io.BytesIO(image_bytes)).convert("RGB")
    file_size = len(image_bytes)
    width, height = img.size

    # Original als WebP-Bytes
    orig_buf = io.BytesIO()
    img.save(orig_buf, format="WEBP", quality=90)
    orig_bytes = orig_buf.getvalue()

    # Thumbnail 300×300
    thumb = img.copy()
    thumb.thumbnail(thumbnail_size, PilImage.LANCZOS)
    thumb_square = PilImage.new("RGB", thumbnail_size, (255, 255, 255))
    offset = (
        (thumbnail_size[0] - thumb.width) // 2,
        (thumbnail_size[1] - thumb.height) // 2,
    )
    thumb_square.paste(thumb, offset)
    thumb_buf = io.BytesIO()
    thumb_square.save(thumb_buf, format="WEBP", quality=85)
    thumb_bytes = thumb_buf.getvalue()

    return orig_bytes, thumb_bytes, file_size, width, height


def _save_generated_image_locally(
    upload_dir: str,
    original_filename: str,
    orig_bytes: bytes,
    thumbnail_filename: str,
    thumb_bytes: bytes,
) -> None:
    """
    Schreibt Original und Thumbnail ins lokale Upload-Verzeichnis (Dev-Modus).
    Blockierende Dateisystem-Arbeit; läuft via asyncio.to_thread im Thread-Pool.
    """
    root = Path(upload_dir).resolve()
    originals_dir = root / "originals"
    thumbnails_dir = root / "thumbnails"
    originals_dir.mkdir(parents=True, exist_ok=True)
    thumbnails_dir.mkdir(parents=True, exist_ok=True)
    (originals_dir / original_filename).write_bytes(orig_bytes)
    (thumbnails_dir / thumbnail_filename).write_bytes(thumb_bytes)


# ── /ai/suggest ────────────────────────────────────────────────────────────────


@router.post("/suggest")
async def suggest_recipes(
    body: SuggestRequest,
    x_gemini_api_key: str | None = Header(None),
):
    """
    Schlägt fünf Rezepte vor, die zur Sammlung, zu den Vorgaben und zur
    Schweizer Saison passen.

    Das Ergebnis wird geprüft, bevor es rausgeht: fehlende Pflichtangaben,
    Wiederholungen aus der Sammlung oder eine Häufung derselben Küche lösen
    genau einen Nachschlag mit benannten Beanstandungen aus. Bleibt auch der
    fehlerhaft, wird gefiltert statt Ausschuss ausgeliefert.
    """
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")

    prompt = build_suggest_prompt(body)

    try:
        result: SuggestResponse = await generate_structured(
            prompt,
            SuggestResponse,
            x_gemini_api_key,
            settings.gemini_flash_model,
            max_output_tokens=SUGGEST_MAX_OUTPUT_TOKENS,
            thinking_level=SUGGEST_THINKING_LEVEL,
        )
        suggestions = list(result.suggestions)

        issues = find_quality_issues(suggestions, body)
        if issues:
            logger.info(f"Vorschlaege nachgefordert: {'; '.join(issues)}")
            retry: SuggestResponse = await generate_structured(
                build_retry_prompt(prompt, issues),
                SuggestResponse,
                x_gemini_api_key,
                settings.gemini_flash_model,
                max_output_tokens=SUGGEST_MAX_OUTPUT_TOKENS,
                thinking_level=SUGGEST_THINKING_LEVEL,
            )
            retry_suggestions = list(retry.suggestions)
            # Nur uebernehmen, wenn der Nachschlag wirklich besser ist —
            # sonst bliebe ein schlechterer zweiter Versuch stehen.
            if len(find_quality_issues(retry_suggestions, body)) < len(issues):
                suggestions = retry_suggestions

        suggestions = normalize_suggestions(suggestions)
        if find_quality_issues(suggestions, body):
            suggestions = drop_unusable(suggestions, body)
    except Exception as e:
        logger.error(f"Suggest-Fehler: {type(e).__name__}: {e}")
        raise HTTPException(status_code=502, detail="KI-Dienst momentan nicht verfügbar.") from None

    # Fortlaufende Nummerierung, auch wenn gefiltert wurde.
    for index, suggestion in enumerate(suggestions, start=1):
        suggestion.id = index

    return {"suggestions": suggestions, "tokens_used": 0}


# ── /ai/generate-recipe ────────────────────────────────────────────────────────

class GenerateRecipeRequest(BaseModel):
    suggestion_title: Annotated[str, Field(min_length=1, max_length=200)]
    suggestion_description: Annotated[str, Field(max_length=500)]
    servings: Annotated[int, Field(ge=1, le=100)] = 4
    cuisine: Annotated[str, Field(max_length=100)] = ""
    dietary: list[Annotated[str, Field(max_length=50)]] = Field(default=[], max_length=20)


@router.post("/generate-recipe", response_model=OcrResult)
async def generate_recipe(
    body: GenerateRecipeRequest,
    x_gemini_api_key: str | None = Header(None),
) -> OcrResult:
    """Generiert ein vollständiges Rezept aus einem Vorschlags-Titel und -Beschreibung."""
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")

    parts = [
        "Du bist ein Schweizer Kochbuch-Autor. Erstelle ein vollständiges Rezept auf Deutsch.",
        f"Titel: {body.suggestion_title}",
        f"Beschreibung: {body.suggestion_description}",
        f"Portionen: {body.servings}",
    ]
    if body.cuisine:
        parts.append(f"Küche: {body.cuisine}")
    if body.dietary:
        parts.append(f"Ernährungsweise: {', '.join(body.dietary)}")
    parts.append(
        "WICHTIG: Verwende ausschliesslich Schweizer Masseinheiten: "
        "g, kg, ml, dl, l, EL (Esslöffel), TL (Teelöffel), KL (Kaffeelöffel), "
        "Msp. (Messerspitze), Prise, Stk. (Stück), Bund, Pkg. (Packung). "
        "Kein 'ß' – immer 'ss'. Difficulty: einfach, mittel oder anspruchsvoll."
    )
    prompt = "\n".join(parts)

    try:
        result: OcrResult = await generate_structured(
            prompt, OcrResult, x_gemini_api_key, settings.gemini_flash_model
        )
    except Exception as e:
        logger.error(f"Generate-Recipe-Fehler: {type(e).__name__}: {e}")
        raise HTTPException(status_code=502, detail="KI-Dienst momentan nicht verfügbar.") from None

    result.source_type = "ai_generated"
    return result


# ── /ai/generate-image ─────────────────────────────────────────────────────────

class GenerateImageRequest(BaseModel):
    recipe_id: Annotated[str, Field(min_length=36, max_length=36)]  # UUID
    title: Annotated[str, Field(min_length=1, max_length=200)]
    ingredients: list[Annotated[str, Field(max_length=100)]] = Field(default=[], max_length=20)
    category: Annotated[str, Field(max_length=100)] = ""
    user_id: Annotated[str, Field(min_length=36, max_length=36)]  # UUID


@router.post("/generate-image")
async def generate_image(
    body: GenerateImageRequest,
    background_tasks: BackgroundTasks,
    x_gemini_api_key: str | None = Header(None),
):
    """
    Generiert ein KI-Bild für ein Rezept, speichert Original + Thumbnail
    und legt einen Image-DB-Eintrag an. Startet Bild-Embedding als Background Task.
    """
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")

    # Gemini Image Generation aufrufen (mit Retry bei fehlendem Bild)
    client = get_gemini_client(x_gemini_api_key)
    image_bytes: bytes | None = None
    max_attempts = 3

    for attempt in range(1, max_attempts + 1):
        # Pro Aufruf und Versuch eine andere Bildsprache — sonst gleichen sich
        # alle Bilder einer Sammlung (siehe image_prompt_service).
        prompt = build_image_prompt(
            body.title, body.ingredients, body.category, seed=uuid.uuid4().hex
        )
        try:
            response = await client.aio.models.generate_content(
                model=settings.gemini_image_gen_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["IMAGE", "TEXT"],
                    thinking_config=types.ThinkingConfig(
                        thinking_level=IMAGE_THINKING_LEVEL
                    ),
                ),
            )
        except Exception as e:
            logger.error(f"Bildgenerierungs-Fehler (Versuch {attempt}): {type(e).__name__}: {e}")
            if attempt == max_attempts:
                raise HTTPException(status_code=502, detail="KI-Bildgenerierung fehlgeschlagen.") from None
            continue

        # Bild-Part aus Antwort extrahieren (Denk-Parts können Entwürfe sein).
        # Ohne Bild (z.B. finish_reason IMAGE_SAFETY/NO_IMAGE) liefert Gemini
        # einen Kandidaten ohne content bzw. parts — dann greift der Retry.
        candidate = response.candidates[0] if response.candidates else None
        parts = (candidate.content.parts if candidate and candidate.content else None) or []
        for part in parts:
            if part.inline_data and part.inline_data.data and not part.thought:
                image_bytes = part.inline_data.data
                break

        if image_bytes:
            logger.info(f"Bild generiert nach {attempt} Versuch(en), {len(image_bytes)} Bytes")
            break

        # Log what we got instead
        parts_info = []
        for part in parts:
            if part.text:
                parts_info.append(f"text({len(part.text)} chars)")
            elif part.inline_data:
                size = len(part.inline_data.data) if part.inline_data.data else 0
                parts_info.append(f"inline_data(mime={part.inline_data.mime_type}, size={size})")
            else:
                parts_info.append("unknown_part")
        finish_reason = getattr(candidate, "finish_reason", None) if candidate else None
        logger.warning(
            f"Kein Bild in Versuch {attempt}/{max_attempts} (finish_reason={finish_reason}). "
            f"Response parts: {parts_info}"
        )

    if not image_bytes:
        raise HTTPException(status_code=502, detail="Kein Bild in der KI-Antwort enthalten (nach 3 Versuchen).")

    # Dateinamen erzeugen
    file_stem = f"ai_{uuid.uuid4().hex}"
    original_filename = f"{file_stem}.webp"
    thumbnail_filename = f"{file_stem}.webp"

    # Mit Pillow verarbeiten: Original als WebP, Thumbnail 300×300.
    # CPU-gebundene PIL-Arbeit läuft im Thread-Pool, sonst blockiert das
    # WebP-Encoding/LANCZOS-Resize den einzigen Event-Loop für ~0,5-2 s und
    # stallt alle anderen Requests mit.
    try:
        orig_bytes, thumb_bytes, file_size, width, height = await asyncio.to_thread(
            _process_generated_image, image_bytes, settings.thumbnail_size
        )
    except Exception as e:
        logger.error(f"Bild-Verarbeitung-Fehler: {type(e).__name__}: {e}")
        raise HTTPException(status_code=500, detail="Bild konnte nicht verarbeitet werden.") from None

    # Upload to Supabase Storage (or local filesystem as fallback)
    if settings.supabase_url:
        bucket = settings.supabase_storage_bucket
        base = f"{settings.supabase_url}/storage/v1/object/{bucket}"
        headers = {
            "Authorization": f"Bearer {settings.supabase_service_role_key}",
            "Content-Type": "image/webp",
        }
        try:
            async with httpx.AsyncClient() as client:
                r1 = await client.put(
                    f"{base}/originals/{original_filename}",
                    content=orig_bytes, headers=headers, timeout=30.0,
                )
                r2 = await client.put(
                    f"{base}/thumbnails/{thumbnail_filename}",
                    content=thumb_bytes, headers=headers, timeout=30.0,
                )
                if r1.status_code >= 400 or r2.status_code >= 400:
                    logger.error(f"Supabase upload failed: orig={r1.status_code} thumb={r2.status_code}")
                    raise HTTPException(status_code=500, detail="Bild-Upload fehlgeschlagen.")
        except httpx.HTTPError as e:
            logger.error(f"Supabase upload error: {type(e).__name__}: {e}")
            raise HTTPException(status_code=500, detail="Bild-Upload fehlgeschlagen.") from None
    else:
        # Local filesystem fallback (dev mode)
        await asyncio.to_thread(
            _save_generated_image_locally,
            settings.upload_dir, original_filename, orig_bytes, thumbnail_filename, thumb_bytes,
        )

    # DB-Eintrag anlegen
    try:
        recipe_uuid = uuid.UUID(body.recipe_id)
        user_uuid = uuid.UUID(body.user_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail="Ungültige recipe_id oder user_id.") from e

    image_id = uuid.uuid4()
    # API-relativer Pfad (konsistent mit dem Upload-Endpunkt: /api/uploads/originals/...)
    db_file_path = f"/api/uploads/originals/{original_filename}"

    # Bild atomisch einfügen und is_primary setzen, wenn noch kein Primary-Image existiert
    async with AsyncSessionLocal() as session, session.begin():
        new_image = Image(
            id=image_id,
            user_id=user_uuid,
            recipe_id=recipe_uuid,
            file_path=db_file_path,
            file_name=original_filename,
            mime_type="image/webp",
            file_size_bytes=file_size,
            width=width,
            height=height,
            source_type="ai_generated",
            alt_text=f"KI-generiertes Bild für {body.title}",
            is_primary=False,
        )
        session.add(new_image)
        await session.flush()

        # Atomar zum Primary machen, wenn kein anderes Primary existiert;
        # RETURNING liefert den gesetzten Wert ohne extra SELECT.
        result = await session.execute(
            update(Image)
            .where(
                Image.id == image_id,
                not_(
                    exists(
                        select(Image.id).where(
                            Image.recipe_id == recipe_uuid,
                            Image.is_primary == True,  # noqa: E712
                            Image.id != image_id,
                        )
                    )
                ),
            )
            .values(is_primary=True)
            .returning(Image.is_primary)
        )
        row = result.one_or_none()
        is_primary_val = row[0] if row else False

    # Bild-Embedding als Background Task starten
    background_tasks.add_task(_bg_embed_image, image_id, x_gemini_api_key)

    return {
        "image_id": str(image_id),
        "thumbnail_url": f"/api/uploads/thumbnails/{thumbnail_filename}",
        "original_url": f"/api/uploads/originals/{original_filename}",
        "width": width,
        "height": height,
        "is_primary": is_primary_val,
    }


# ── /ai/scale-recipe ───────────────────────────────────────────────────────────

class IngredientItem(BaseModel):
    name: Annotated[str, Field(max_length=200)]
    amount: float | None = None
    unit: Annotated[str, Field(max_length=20)] = ""


class ScaleRecipeRequest(BaseModel):
    ingredients: list[IngredientItem] = Field(max_length=200)
    instructions: Annotated[str, Field(max_length=50_000)]
    original_servings: Annotated[int, Field(ge=1, le=1000)]
    target_servings: Annotated[int, Field(ge=1, le=1000)]


class ScaledIngredient(BaseModel):
    name: str
    amount: float | None
    unit: str


class ScaleHints(BaseModel):
    hints: list[str]


class ScaleResponse(BaseModel):
    scaled_ingredients: list[ScaledIngredient]
    hints: list[str]
    factor: float


def _format_amount(amount: float) -> float:
    """Rundet Mengen auf 1 Dezimalstelle, entfernt unnötige Nullen."""
    rounded = round(amount, 1)
    # Wenn es eine ganze Zahl ist, als int zurückgeben (aber als float typisiert)
    return float(int(rounded)) if rounded == int(rounded) else rounded


def _simplify_unit(amount: float, unit: str) -> tuple[float, str]:
    """Vereinfacht Einheiten: ≥1000ml→l, ≥1000g→kg."""
    unit_lower = unit.lower().strip()
    if unit_lower == "ml" and amount >= 1000:
        return round(amount / 1000, 2), "l"
    if unit_lower == "g" and amount >= 1000:
        return round(amount / 1000, 2), "kg"
    return amount, unit


@router.post("/scale-recipe", response_model=ScaleResponse)
async def scale_recipe(
    body: ScaleRecipeRequest,
    x_gemini_api_key: str | None = Header(None),
) -> ScaleResponse:
    """Skaliert ein Rezept auf eine neue Portionsgrösse. Bei extremer Skalierung KI-Hinweise."""
    if body.original_servings <= 0 or body.target_servings <= 0:
        raise HTTPException(status_code=400, detail="Portionsgrössen müssen grösser als 0 sein.")

    factor = body.target_servings / body.original_servings

    scaled: list[ScaledIngredient] = []
    for ing in body.ingredients:
        if ing.amount is not None:
            new_amount = ing.amount * factor
            new_amount, new_unit = _simplify_unit(new_amount, ing.unit)
            scaled.append(
                ScaledIngredient(
                    name=ing.name,
                    amount=_format_amount(new_amount),
                    unit=new_unit,
                )
            )
        else:
            scaled.append(ScaledIngredient(name=ing.name, amount=None, unit=ing.unit))

    # Gemini-Hinweise nur bei extremer Skalierung
    hints: list[str] = []
    if (factor < 0.5 or factor > 2.0) and x_gemini_api_key:
        prompt = (
            f"Ein Rezept wird auf Faktor {factor:.2f} skaliert "
            f"(von {body.original_servings} auf {body.target_servings} Portionen). "
            "Gib 2–4 kurze, praktische Hinweise auf Deutsch (Schweizer Standard) für diese Skalierung. "
            "Denke an Backzeiten, Konsistenz, Gewürze und Technik."
        )
        try:
            hints_result: ScaleHints = await generate_structured(
                prompt, ScaleHints, x_gemini_api_key, settings.gemini_flash_model
            )
            hints = hints_result.hints
        except Exception as e:
            logger.warning(f"Scale-Hinweise-Fehler: {type(e).__name__}: {e}")
            # Hinweise sind optional – kein Fehler werfen

    return ScaleResponse(scaled_ingredients=scaled, hints=hints, factor=round(factor, 4))


# ── /ai/nutrition ──────────────────────────────────────────────────────────────

class NutritionRequest(BaseModel):
    ingredients: list[IngredientItem] = Field(max_length=200)
    servings: Annotated[int, Field(ge=1, le=1000)] = 4


class NutritionPerServing(BaseModel):
    kcal: int
    protein_g: float
    fat_g: float
    carbs_g: float
    fiber_g: float
    confidence: str = "ca."


class NutritionResponse(BaseModel):
    per_serving: NutritionPerServing
    label: str


@router.post("/nutrition", response_model=NutritionResponse)
async def calculate_nutrition(
    body: NutritionRequest,
    x_gemini_api_key: str | None = Header(None),
) -> NutritionResponse:
    """Schätzt Nährwerte pro Portion basierend auf der Zutatenliste."""
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")
    if body.servings <= 0:
        raise HTTPException(status_code=400, detail="Portionsgrösse muss grösser als 0 sein.")

    ingredient_lines = []
    for ing in body.ingredients:
        amount_str = f"{ing.amount} {ing.unit}".strip() if ing.amount else ""
        ingredient_lines.append(f"- {amount_str} {ing.name}".strip())

    prompt = (
        f"Berechne die Nährwerte pro Portion für folgendes Rezept ({body.servings} Portionen).\n"
        "Zutaten:\n"
        + "\n".join(ingredient_lines)
        + "\n\nGib die Nährwerte pro Portion an: kcal (Ganzzahl), "
        "protein_g, fat_g, carbs_g, fiber_g (je eine Dezimalstelle). "
        "confidence immer 'ca.' (Schätzung). Alle Werte auf Deutsch."
    )

    try:
        per_serving: NutritionPerServing = await generate_structured(
            prompt,
            NutritionPerServing,
            x_gemini_api_key,
            settings.gemini_flash_model,
        )
    except Exception as e:
        logger.error(f"Nutrition-Fehler: {type(e).__name__}: {e}")
        raise HTTPException(status_code=502, detail="KI-Dienst momentan nicht verfügbar.") from None

    label = f"ca. {per_serving.kcal} kcal"
    return NutritionResponse(per_serving=per_serving, label=label)


# ── Ersatz-Assistent (Phase 21) ──────────────────────────────────────────────


@router.post("/substitute", response_model=SubstituteResponse)
async def substitute_ingredient(
    body: SubstituteRequest,
    x_gemini_api_key: str | None = Header(None),
) -> SubstituteResponse:
    """Drei Ersatzmöglichkeiten für eine fehlende Zutat, mit Menge und Auswirkung."""
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")

    prompt = build_substitute_prompt(body)
    try:
        raw: SubstituteResponse = await generate_structured(
            prompt,
            SubstituteResponse,
            x_gemini_api_key,
            settings.gemini_flash_model,
        )
    except Exception as e:
        logger.error(f"Substitute-Fehler: {type(e).__name__}: {e}")
        raise map_gemini_error(e) from e

    result = normalize_substitutes(raw)
    if not result.substitutes:
        logger.error("Substitute: Modell lieferte keine brauchbare Ersatzliste")
        raise HTTPException(status_code=502, detail="KI-Dienst momentan nicht verfügbar.")
    return result


# ── KI-Wochenplan (Phase 21) ─────────────────────────────────────────────────

PLAN_MAX_OUTPUT_TOKENS = 8192
PLAN_THINKING_LEVEL = "low"


@router.post("/plan-week", response_model=PlanWeekResult)
async def plan_week(
    body: PlanWeekRequest,
    x_gemini_api_key: str | None = Header(None),
) -> PlanWeekResult:
    """Wochenplan aus den eigenen Rezepten: Modell wählt, Schranke prüft, Auffüller garantiert Vollständigkeit."""
    if not x_gemini_api_key:
        raise HTTPException(status_code=400, detail="Kein KI-Schlüssel angegeben.")
    if not body.candidates and body.new_suggestions_max == 0:
        raise HTTPException(
            status_code=400,
            detail={"code": "no_candidates", "message": "Keine eigenen Rezepte vorhanden."},
        )

    prompt = build_plan_prompt(body)
    try:
        result: PlanWeekResponse = await generate_structured(
            prompt,
            PlanWeekResponse,
            x_gemini_api_key,
            settings.gemini_flash_model,
            max_output_tokens=PLAN_MAX_OUTPUT_TOKENS,
            thinking_level=PLAN_THINKING_LEVEL,
        )
        entries = list(result.entries)

        issues = find_plan_issues(entries, body)
        if issues:
            logger.info(f"Wochenplan: {len(issues)} Beanstandung(en), ein Nachschlag")
            retry: PlanWeekResponse = await generate_structured(
                build_plan_retry_prompt(prompt, issues),
                PlanWeekResponse,
                x_gemini_api_key,
                settings.gemini_flash_model,
                max_output_tokens=PLAN_MAX_OUTPUT_TOKENS,
                thinking_level=PLAN_THINKING_LEVEL,
            )
            retry_entries = list(retry.entries)
            if len(find_plan_issues(retry_entries, body)) < len(issues):
                entries = retry_entries
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Wochenplan-Fehler: {type(e).__name__}: {e}")
        raise map_gemini_error(e) from e

    repaired, filled = repair_plan(entries, body)
    return PlanWeekResult(
        entries=repaired,
        filled_by_fallback=filled,
        issues_remaining=find_plan_issues(repaired, body),
    )
