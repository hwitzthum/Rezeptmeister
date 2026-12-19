# Rezeptmeister – Implementierungsplan

**Status:** Phasen 1–18 abgeschlossen ✅ · Phase 19 (Mobile/PWA) abgeschlossen ✅ (2026-08-28) · Phase 20 (UX) abgeschlossen ✅ (2026-08-28) · Phase 21 (Kochhistorie, Backup, KI-Wochenplan) abgeschlossen ✅ (2026-08-30)  
**Ziel:** KI-gestützte Rezeptverwaltung für den Schweizer Markt  
**Stack:** Next.js + FastAPI + PostgreSQL/pgvector + Gemini Embedding 2  

---

## Phase 1 – Fundament & Infrastruktur

### 1.1 Projektstruktur & Docker Setup
- [x] Verzeichnisstruktur anlegen (`frontend/`, `backend/`, `db/`, `uploads/`)
- [x] `docker-compose.yml` erstellen (pgvector/pgvector:pg16, FastAPI)
- [x] `db/init.sql` mit pgvector Extension und vollem Schema erstellen
- [x] `db/seed.sql` mit 9 Schweizer Musterrezepten
- [x] `.env.example` anlegen
- [x] **E2E-Test:** FastAPI /health (skipped – Backend nicht gestartet), Next.js-Tests alle grün

### 1.2 Next.js Frontend Setup
- [x] Next.js 16 App Router mit TypeScript initialisieren (`frontend/`)
- [x] Tailwind CSS v4 konfigurieren (Custom Design System in globals.css: Terrakotta #C24D2C, Cremeweis #FFF8F0, Gold #D4A843)
- [x] **Frontend-Design-Skill:** Design-System definiert (Tokens, Farben "Schweizer Küchenmagazin", Playfair Display + DM Sans, Grain-Textur, Animationen)
- [x] Root-Layout mit Playfair/DM Sans, lang="de-CH", deutschem Metadata
- [x] Globale UI-Basiskomponenten: Button (6 Varianten), Input/Textarea/Select, RecipeCard, Badge/DifficultyBadge/SourceBadge, Modal/ConfirmDialog
- [x] Sidebar (Desktop) + BottomNav (Mobile) Layout-Komponenten
- [x] Drizzle ORM einrichten (Schema alle 9 Tabellen, customType Vector(3072), Relations, Lazy-Init für Build-Kompatibilität)
- [x] NextAuth.js v5 konfigurieren (Credential Provider, JWT-Sessions, status=approved-Check, bcrypt)
- [x] `src/proxy.ts` (Next.js 16: middleware.ts → proxy.ts) – schützt alle nicht-öffentlichen Routen
- [x] `drizzle.config.ts` für Migrationen
- [x] **E2E-Test (Playwright):** 11/11 Tests (Phase 1) + 12/12 Tests (Phase 1.2) grün ✅

### 1.3 FastAPI Backend Setup
- [x] `backend/pyproject.toml` mit uv einrichten (FastAPI, SQLAlchemy, Alembic, asyncpg, pgvector, alle KI-Libs)
- [x] `backend/app/main.py` FastAPI-Einstiegspunkt mit CORS
- [x] `backend/app/config.py` mit Pydantic Settings
- [x] SQLAlchemy Modelle für alle DB-Tabellen (inkl. VECTOR(3072)-Spalten via pgvector)
- [x] Alembic env.py + script.py.mako einrichten
- [x] `backend/Dockerfile` erstellen
- [x] Health-Check-Endpoint `/health`
- [x] **E2E-Test:** FastAPI `/health` (skipped – Backend startet per `docker compose up`) ✅

---

## Phase 2 – Authentifizierung (F-AUTH-01 bis F-AUTH-04)

### 2.1 Registrierung & Login
- [x] API-Route `POST /api/auth/register` (Name, E-Mail, Passwort → status=pending, bcrypt-Hash)
- [x] NextAuth Credential Provider (prüft status=approved)
- [x] Registrierungsseite `/auth/registrieren` mit Formular und Validierung
- [x] Login-Seite `/auth/anmelden` mit Fehlerbehandlung
- [x] Pending-Hinweisseite: "Ihre Registrierung wird geprüft"
- [x] Middleware: Route-Schutz für alle authentifizierten Bereiche
- [x] **E2E-Test (Playwright):** Registrierung → Pending-Seite → Login mit pending schlägt fehl

### 2.2 Admin-Dashboard (F-AUTH-04)
- [x] Seeder: Admin-User in `db/seed.sql` (harrywitzthum@gmail.com)
- [x] Admin-Dashboard-Seite `/admin` (nur role=admin)
- [x] Benutzerliste mit Filtermöglichkeiten (pending/approved/rejected)
- [x] Aktionen: Freigeben, Ablehnen, Rolle ändern, Löschen (mit Bestätigungsdialog)
- [x] Paginierung und Suchfunktion
- [x] API-Routes `GET /api/admin/users`, `PUT/DELETE /api/admin/users/[id]`
- [x] **E2E-Test:** Admin loggt ein → sieht pending User → gibt frei → User kann sich einloggen

### 2.3 BYOK API-Schlüssel-Verwaltung (F-AUTH-03)
- [x] AES-256-GCM-Verschlüsselung für API-Schlüssel (`ENCRYPTION_KEY` aus ENV)
- [x] API-Route `PUT /api/settings/api-key` (verschlüsseln + speichern)
- [x] API-Route `GET /api/settings/api-key` (maskiert) + `DELETE`
- [x] Einstellungsseite `/einstellungen` mit API-Schlüssel-Formular
- [x] Maskierter Platzhalter im Frontend (z.B. `sk-...abc1`)
- [x] UI-Hinweis wenn kein API-Schlüssel gesetzt ("KI-Funktionen deaktiviert")
- [x] **E2E-Test:** API-Schlüssel setzen, maskiert anzeigen, KI-Hinweis verschwindet

---

## Phase 3 – Rezeptverwaltung CRUD (F-REC-01 bis F-REC-05)

### 3.1 Rezept erstellen (F-REC-01)
- [x] API-Route `POST /api/recipes` (Validierung, Cascade-Insert Zutaten)
- [x] Rezepterstellungsseite `/rezepte/neu`
- [x] **Frontend-Design-Skill:** Rezeptformular-Komponente (mehrstufig: Grunddaten → Zutaten → Anleitung → Metadaten)
- [x] Dynamische Zutatenliste (Zeilen hinzufügen/entfernen, Drag-and-Drop-Sort)
- [x] Schweizer Masseinheiten-Dropdown (g, kg, ml, dl, l, EL, TL, KL, Msp., Prise, Stk., Bund, Pkg., Scheibe, Dose, Becher, Pfd.)
- [x] Autocomplete für Kategorie, Küche, Tags
- [x] Plain Textarea für Zubereitungsanleitung (mehrstufig-Wizard)
- [x] Asynchrone Embedding-Anfrage an FastAPI nach dem Speichern
- [x] **E2E-Test (Playwright):** Komplettes Rezept erstellen, alle Pflichtfelder validieren, gespeichertes Rezept anzeigen

### 3.2 Rezeptliste & Übersicht (F-REC-05)
- [x] API-Route `GET /api/recipes` (paginiert, gefiltert, sortiert)
- [x] Rezeptliste-Seite `/rezepte`
- [x] **Frontend-Design-Skill:** Rezeptkarten-Komponente (Bild-Platzhalter, Titel, Kategorie, Zeit, Bewertung)
- [x] Sortierung: Neueste, Alphabetisch, Zuletzt bearbeitet
- [x] Schnellfilter-Leiste (Kategorie, Küche, Schwierigkeitsgrad, Favoriten-Toggle)
- [x] "Mehr laden"-Button (20 pro Ladung)
- [x] **E2E-Test:** Rezeptliste lädt, Filterung und Sortierung funktionieren

### 3.3 Rezeptdetailansicht (F-REC-04)
- [x] API-Route `GET /api/recipes/[id]`
- [x] Detailseite `/rezepte/[id]`
- [x] **Frontend-Design-Skill:** Hero-Bereich, Zutaten-Panel, Anleitung-Ansicht
- [x] Portionsregler (live-Umrechnung aller Zutatenmengen via `formatAmount`)
- [x] Aktionsleiste: Bearbeiten, Löschen (Confirm-Dialog), Favoriten-Toggle
- [x] Metadaten-Chips (Zeit, Schwierigkeitsgrad, Kategorie, Tags)
- [x] **E2E-Test:** Rezeptdetail lädt vollständig, Portionsregler rechnet korrekt um

### 3.4 Rezept bearbeiten & löschen (F-REC-02/03)
- [x] API-Route `PUT /api/recipes/[id]` (Berechtigungs-Check: Ersteller oder Admin)
- [x] API-Route `DELETE /api/recipes/[id]` (Cascade-Delete)
- [x] API-Route `PATCH /api/recipes/[id]/favorit` (Toggle)
- [x] Bearbeitungsseite `/rezepte/[id]/bearbeiten` (Formular vorbefüllt)
- [x] Bestätigungsdialog vor dem Löschen
- [x] Embedding-Neuberechnung bei inhaltlichen Änderungen
- [x] **E2E-Test:** Rezept bearbeiten, Änderungen persistiert; Rezept löschen, Confirmation-Dialog ✅ 17/17 Tests grün

---

## Phase 4 – Bildverwaltung (F-IMG-01 bis F-IMG-04)

### 4.1 Bild-Upload (F-IMG-01)
- [x] API-Route `POST /api/images/upload` (Validierung MIME-Type, max 10 MB)
- [x] Thumbnail-Generierung (300×300 WebP) via sharp
- [x] Lokale Speicherung in `uploads/originals/` und `uploads/thumbnails/`
- [x] FastAPI: Bild-Embedding via Gemini Embedding 2 asynchron (Phase-4-Stub, Phase-6-Implementierung)
- [x] **Frontend-Design-Skill:** Drag-and-Drop Upload-Zone mit Fortschrittsanzeige (ImageUploadZone)
- [x] **E2E-Test:** Bild hochladen, Thumbnail erscheint, Fehlermeldung bei falschem Format

### 4.2 Bilder einem Rezept zuordnen (F-IMG-02/03/04)
- [x] API-Route `DELETE /api/images/[id]`
- [x] API-Route `PATCH /api/images/[id]` (is_primary setzen, recipe_id zuordnen)
- [x] API-Route `GET /api/images` (Galerie, gefiltert)
- [x] Bildergalerie-Seite `/bilder`
- [x] Drag-and-Drop-Sortierung innerhalb Rezept (frontend-only via @dnd-kit/sortable)
- [x] Batch-Zuordnung und Batch-Löschung
- [x] Bestätigungsdialog vor Bildlöschung
- [x] **E2E-Test:** Bild hochladen, Rezept zuordnen, als Hauptbild markieren, löschen ✅ 17/17 Tests grün

---

## Phase 5 – Volltext-Suche & Filter (F-SEARCH-01/03)

### 5.1 Volltextsuche
- [x] PostgreSQL `tsvector`-Spalte für Rezepte (Deutsch, `german` config)
- [x] Trigger oder Computed Column für automatische Aktualisierung
- [x] API-Route `GET /api/recipes?q=...` mit `tsquery`-Suche (`websearch_to_tsquery`, Gewichtung A/B/C)
- [x] **Frontend-Design-Skill:** Suchleiste mit Debounce (400ms), Suchbegriffe hervorgehoben (`<mark>`)
- [x] Suche-Seite `/suche`
- [x] **E2E-Test:** Suchbegriff eingeben, relevante Rezepte erscheinen mit Highlighting ✅ 21/21 Tests grün

### 5.2 Kategoriebasierte Filter (F-SEARCH-03)
- [x] Erweiterte Filter-UI in der Seitenleiste der Suche
- [x] Filter: Kategorie, Küche, Ernährungsform, Schwierigkeitsgrad, Zeitaufwand, Zutaten
- [x] Filter in URL abgebildet (shareable)
- [x] Treffer-Zähler pro Filteroption (Faceted Counts via `includeFacets=true`)
- [x] **E2E-Test:** Mehrere Filter kombinieren, URL teilen, Filter nach Reload korrekt gesetzt ✅

---

## Phase 6 – FastAPI KI-Pipeline (Embeddings & OCR)

### 6.1 Embedding-Service
- [x] FastAPI-Router `POST /embed/text` (gemini-embedding-2-preview)
- [x] FastAPI-Router `POST /embed/image` (nativ multimodal, kein describe-then-embed)
- [x] FastAPI-Router `POST /embed/multimodal` (Text + Bild interleaved)
- [x] `embedding_service.py` mit google-genai SDK (google-generativeai deprecated → ersetzt)
- [x] Inhaltspräfixe statt task_type: "search_document: " / "search_query: " (gemini-embedding-2-preview unterstützt task_type nicht)
- [x] Background Tasks für asynchrone Embedding-Erstellung (nie blockierend)
- [x] Batch-Embedding-Funktion
- [x] halfvec+HNSW-Index auf `recipes.embedding` und `images.embedding` (Alembic Migration 0001)
- [x] X-Gemini-API-Key Header-Weitergabe: Next.js injiziert entschlüsselten Schlüssel bei fire-and-forget Calls
- [x] **Test:** 12 Backend-Tests grün, 7 Route-Tests (skip ohne asyncpg im PATH, per Konvention) ✅

### 6.2 OCR / Textextraktion aus Bildern (F-AI-01)
- [x] FastAPI-Router `POST /ocr/extract` (Bild + gemini-3.1-pro-preview multimodal)
- [x] Strukturierte Extraktion: Titel, Zutaten (mit CH-Masseinheiten), Anleitung, Metadaten (Pydantic response_schema)
- [x] Übersetzung von Nicht-Deutsch ins Deutsche (Prompt-Instruktion)
- [x] Next.js: API-Route `/api/ai/ocr` (Proxy zu FastAPI mit User-API-Schlüssel, AI_LIMIT Rate-Limit)
- [x] OCR-Vorschau-Panel `OcrPreviewPanel.tsx` mit Editiermöglichkeit vor dem Speichern
- [x] Rezept aus OCR-Ergebnis erstellen (source_type=image_ocr), Bild wird automatisch zugeordnet
- [x] **E2E-Test:** 5/5 Phase-6-Tests grün ✅

---

## Phase 7 – Semantische Suche (F-SEARCH-02)

### 7.1 Vektorsuche im Backend
- [x] FastAPI-Router `POST /search/semantic` (Query-Embedding + pgvector Cosinus-Ähnlichkeit)
- [x] FastAPI-Router `POST /search/hybrid` (Volltext + Vektor kombiniert, RRF-Ranking)
- [x] Bild → Rezept Cross-Modal-Suche
- [x] Next.js API-Route `/api/search/semantic` (Proxy)
- [x] **Frontend-Design-Skill:** Semantische Suche UI mit natürlicher Sprache, Cross-Modal-Upload
- [x] **E2E-Test:** Natürlichsprachliche Suchanfrage → relevante Ergebnisse ✅ 8/8 Tests grün

---

## Phase 8 – KI-Funktionen (F-AI-02 bis F-AI-07)

### 8.1 Rezeptvorschläge (F-AI-02)
- [x] FastAPI-Router `POST /ai/suggest` (Gemini Flash, strukturierter Output, 5 Vorschläge)
- [x] Kontext: verfügbare Zutaten, Küchenart, Zeitbudget, Saisonalität (CH)
- [x] Generierung von 5 Vorschlägen mit Titel + Beschreibung + Zeitschätzung
- [x] Vollständige Rezeptgenerierung bei Auswahl (`POST /ai/generate-recipe`)
- [x] Token-Verbrauchsanzeige
- [x] **Frontend-Design-Skill:** Vorschlags-Interface (`RecipeSuggestions.tsx`) mit Einschränkungsoptionen, Regenerieren-Button, Seite `/vorschlaege`
- [x] **E2E-Test:** `phase-8.spec.ts` — Vorschläge generieren, Rezept aus Vorschlag erstellen

### 8.2 Intelligente Portionsumrechnung (F-AI-03 KI)
- [x] FastAPI-Router `POST /ai/scale-recipe`
- [x] KI-Hinweise bei starker Skalierung (Faktor > 2 oder < 0.5; Gewürze, Backzeiten, Rundung)
- [x] Einheitenkonvertierung: ≥1000 ml → l, ≥1000 g → kg
- [x] `ScalingHintsPanel.tsx` in Rezeptdetailansicht eingebettet
- [x] **E2E-Test:** Skalierungshinweise bei 5× Faktor erscheinen

### 8.3 Bildgenerierung (F-AI-04)
- [x] FastAPI-Router `POST /ai/generate-image` (gemini-2.5-flash-image)
- [x] Automatische Prompt-Erstellung aus Rezepttitel + Zutaten + Kategorie
- [x] Generiertes Bild mit "KI-generiert"-Badge (`source_type='ai_generated'`)
- [x] Bild-Embedding erstellen nach Generierung (Background Task)
- [x] `GenerateImageButton.tsx` — erscheint wenn kein Hauptbild vorhanden
- [x] **E2E-Test:** Bildgenerierung via API gibt `image_id` + `thumbnail_url` zurück

### 8.4 URL-Import (F-AI-06)
- [x] FastAPI-Router `POST /import/url`
- [x] Webseite abrufen, schema.org/Recipe JSON-LD bevorzugt parsen (BeautifulSoup4)
- [x] Fallback: KI-basiertes Parsing (Gemini Flash)
- [x] CH-Masseinheiten-Konvertierung (cups → dl, oz/lb → g, tbsp → EL, tsp → TL, °F → °C)
- [x] Next.js API-Route `/api/ai/import-url`
- [x] **Frontend-Design-Skill:** `UrlImportDialog.tsx` (2-Schritt-Modal mit OcrPreviewPanel)
- [x] **E2E-Test:** URL-Import von Chefkoch gibt Titel zurück

### 8.5 Websuche nach Rezepten (F-AI-05)
- [x] FastAPI-Router `POST /search/web` (Gemini Grounding / Google Search)
- [x] Suchresultate-Liste mit Titel, Quelle (Domain), Vorschau
- [x] Import eines Suchresultats via URL-Import-Dialog
- [x] `WebSearchResults.tsx` — neuer "Web"-Tab in `/suche`
- [x] **E2E-Test:** Websuche gibt Ergebnisse mit `url` zurück

### 8.6 Nährwertberechnung (F-AI-07)
- [x] FastAPI-Router `POST /ai/nutrition` (Gemini Flash, strukturierter Output)
- [x] Schätzung aus Zutatenliste (kcal, Protein, Fett, KH, Ballaststoffe)
- [x] "ca. 450 kcal"-Kennzeichnung
- [x] Manuelle Überschreibung + Speichern via `PATCH /api/recipes/[id]/nutrition`
- [x] `NutritionPanel.tsx` in Rezeptdetailansicht
- [x] **E2E-Test:** Nährwerte berechnen → `per_serving.kcal > 0`, Label korrekt

---

## Phase 9 – Notizen & Memory (F-NOTE-01)

- [x] API-Routes `GET/POST/PUT/DELETE /api/notes/[recipeId]`
- [x] Notiztypen: Tipp, Variation, Erinnerung, Bewertung (1–5 Sterne), Allgemein
- [x] Durchschnittsbewertung auf Rezeptkarte anzeigen
- [x] **Frontend-Design-Skill:** Notizen-Panel in Rezeptdetail (Tabbed, Sternebewertung-Komponente)
- [x] **E2E-Test:** Notiz erstellen, bewerten, Durchschnittsstern auf Karte sichtbar

---

## Phase 10 – Einkaufsliste (F-SHOP-01/02)

- [x] API-Routes `GET/POST/PUT/DELETE /api/shopping-list`
- [x] Intelligentes Zusammenführen doppelter Zutaten (200g Mehl + 300g Mehl = 500g Mehl)
- [x] Kategorisierung nach Ladenabteilung (Obst & Gemüse, Milchprodukte, etc.)
- [x] **Frontend-Design-Skill:** Einkaufslisten-UI (mobil-optimiert, grosse Touch-Ziele, Abhaken-Funktion)
- [x] "Alle abhaken" / Reset
- [x] Aus Rezeptdetail: Zutaten zur Einkaufsliste hinzufügen
- [x] Aus Wochenplan: Einkaufsliste generieren
- [x] Manueller Eintrag
- [x] **E2E-Test:** Zutaten aus Rezept hinzufügen, zusammenführen testen, abhaken, Reset ✅ 8/8 Tests grün

---

## Phase 11 – Wochenplanung (F-PLAN-01)

- [x] API-Routes `GET/POST/PUT/DELETE /api/meal-plans`
- [x] **Frontend-Design-Skill:** Kalenderansicht (Wochenansicht), Drag-and-Drop Slots
- [x] 4 Slots pro Tag: Frühstück, Mittagessen, Abendessen, Snack
- [x] Portionsgrösse pro Eintrag anpassbar
- [x] Navigation vor/zurück (Wochen)
- [x] "Einkaufsliste generieren"-Button
- [x] **E2E-Test:** Rezept per Drag-and-Drop in Slot ziehen, Einkaufsliste aus Plan generieren ✅ 7/7 Tests grün

---

## Phase 12 – Sammlungen / Kochbücher (F-COLL-01)

- [x] API-Routes `GET/POST/PUT/DELETE /api/collections`
- [x] API-Route `POST/DELETE /api/collections/[id]/rezepte`
- [x] **Frontend-Design-Skill:** Sammlungs-Grid mit Titelbildern, Drag-and-Drop innerhalb Sammlung
- [x] Rezept zu Sammlung hinzufügen (aus Detailansicht)
- [x] CRUD Sammlung (Name, Beschreibung, Titelbild)
- [x] **E2E-Test:** Sammlung erstellen, Rezepte hinzufügen/entfernen, sortieren ✅ 8/8 Tests grün

---

## Phase 13 – Kochmodus & Drucken

### 13.1 Kochmodus
- [x] Vollbild-Layout-Komponente (Wake Lock API)
- [x] Schritt-für-Schritt-Navigation (Swipe-Gesten oder Buttons)
- [x] Zutatenliste als Overlay
- [x] Timer-Integration bei Zeitangaben
- [x] Grosses, lesbares Font (min. 18px Text, 24px Zutaten)
- [x] **E2E-Test:** Kochmodus starten, Steps durchnavigieren, Beenden ✅ 5/5 Tests grün

### 13.2 Drucken & PDF-Export (F-PRINT-01, F-SHARE-01)
- [x] Print-CSS-Stylesheet
- [x] Optionen: mit/ohne Bild, aktuelle Portionsgrösse
- [x] PDF-Generierung (@react-pdf/renderer) für Einzelrezept und Sammlung
- [x] **E2E-Test:** Druckvorschau öffnen, PDF herunterladen ✅ 4/4 Tests grün, 9/9 gesamt

---

## Phase 14 – Einheitenumrechner (F-CONV-01)

- [x] `frontend/src/lib/units/` Konvertierungs-Utilities (US cups ↔ dl/g, °F ↔ °C, oz ↔ g, etc.)
- [x] Zutatenbewusste Konvertierung (1 Cup Mehl = 125g, 1 Cup Zucker = 200g)
- [x] **Frontend-Design-Skill:** Eigenständige Umrechner-Seite `/werkzeuge` (Sofortergebnis, zutatenbewusst)
- [x] **E2E-Test:** Verschiedene Einheiten umrechnen, zutatenbewusst ✅ 7/7 Tests grün

---

## Phase 15 – Dashboard (F-UI-05.3)

- [x] **Frontend-Design-Skill:** Gesamtes Dashboard `/` (Begrüssung, Karussell, Widgets)
- [x] "Zuletzt bearbeitet"-Karussell (letzte 5 Rezepte)
- [x] Favoriten-Schnellzugriff
- [x] "Rezeptvorschlag des Tages" (KI, falls API-Schlüssel vorhanden)
- [x] Schnellzugriff-Buttons: Neues Rezept, Bild hochladen, URL importieren
- [x] Einkaufslisten-Widget (Anzahl offener Einträge)
- [x] Wochenplan-Vorschau (heutiger Tag)
- [x] **E2E-Test:** Dashboard lädt, alle Widgets korrekt, Karussell scrollt ✅ 8/8 Tests grün

---

## Phase 16 – "Was kann ich kochen?" (F-SEARCH-04)

- [x] Zutaten-Eingabe mit Autocomplete
- [x] Matching-Algorithmus: Rezepte mit höchstem Übereinstimmungsgrad
- [x] Ergebnisse zeigen: "4 von 6 Zutaten vorhanden"
- [x] Fehlende Zutaten direkt zur Einkaufsliste
- [x] **E2E-Test:** Zutaten eingeben, Ergebnisse nach Übereinstimmung sortiert ✅ 10/10 Tests grün

---

## Phase 17 – PWA & Offline-Zugang

- [x] Hand-written Service Worker (`public/sw.js`) mit CacheFirst/NetworkFirst-Strategien + Offline-Fallback
- [x] Rezepte für Offline-Zugang markieren (OfflineToggleButton in Rezeptdetail, IndexedDB via `idb`)
- [x] Offline-Caching-Strategie (ausgewählte Rezepte in IndexedDB, Thumbnails als Blobs)
- [x] App Manifest (`manifest.ts`, PWA Icons 192/384/512/maskable, theme_color #C24D2C, Viewport meta)
- [x] Offline-Seiten (`/offline` Rezeptliste + `/offline/rezept` Detailansicht aus IDB)
- [x] useOnlineStatus Hook + OfflineIndicator Banner
- [x] ServiceWorkerRegistration Komponente
- [x] **E2E-Test:** 7/7 Tests grün ✅ (Manifest, SW, Toggle, Cache, Liste, Viewer, Uncache)

---

## Phase 18 – Non-Functional & Finalisierung

- [x] Rate Limiting: custom in-memory rate limiter auf alle Next.js API Routes (100/15min), strenger auf KI-Endpunkten ✅ 34/37 Routes (3 absichtlich offen: NextAuth, health, uploads)
- [x] Input-Validierung und Sanitisierung (zod auf allen API-Routes) ✅ 32/37 Routes (5 ohne Eingabe: NextAuth, health, uploads, favorit-Toggle, DELETE)
- [x] CSRF-Schutz via NextAuth ✅ Implizit via JWT-Strategie
- [x] WCAG 2.1 AA: Kontraste prüfen, Tastaturnavigation, ARIA-Labels ✅ Skip-to-content, Kontrastfixes, alt-Texte, aria-expanded, Fokus-Trap
- [x] Dark Mode implementieren (abgedunkelte warme Farbtöne) ✅ next-themes + ThemeProvider + ThemeToggle + ~45 Komponenten mit dark:-Varianten
- [x] Performance-Optimierung (next/image, lazy loading, bundle analysis) ✅ next/image in 7 Stellen, next.config.ts optimiert, lazy loading
- [x] Admin: Re-Embedding-Funktion für alle Rezepte ✅ FastAPI POST /admin/re-embed-user + Next.js Proxy + Admin-UI-Button
- [x] `db/seed.sql` mit Testdaten (5–10 Schweizer Musterrezepte) ✅ 9 Rezepte (5 bestehende + 4 neue: Älplermagronen, Basler Mehlsuppe, Bündner Gerstensuppe, Vermicelles)
- [x] README aktualisieren (alle Features dokumentiert, Setup-Anleitung) ✅ Vollständiges README.md auf Deutsch mit 11 Abschnitten
- [x] Deployment-Dokumentation (Vercel, Railway/Fly.io, Supabase) ✅ Im README integriert
- [x] **E2E-Test (Full Journey):** Registrierung → Admin-Freigabe → Login → Rezept erstellen → OCR → Suchen → Einkaufsliste → Wochenplan ✅ 8 serielle Tests in phase-18.spec.ts

---

## Phase 19 – Mobile-Tauglichkeit (PWA)

**Quelle:** `SPEC_1.md` (lebender Fortschritts-Tracker, dort auch die Review-Einträge je Stream).
**Branch:** `feature/mobile-pwa`. Vier Wellen, innerhalb einer Welle parallel bei disjunktem Dateibesitz.

### 19.0 Welle 0 – Fundament & geteilte Primitive (Stream F)
- [x] **F.1** `layout.tsx`: `viewport` mit `device-width`, `initialScale: 1`, `viewportFit: "cover"`; kein `userScalable: false`; `themeColor` als Light/Dark-Paar; `metadata.icons.apple`
- [x] **F.2** `globals.css`: Safe-Area-Utilities, `.min-tap`, `-webkit-tap-highlight-color`, `overscroll-behavior-y`, `touch-action: manipulation`, 16 px Mindestschrift für Formularfelder
- [x] **F.3** `manifest.ts`: `orientation: any`, `id`, `display_override`, `shortcuts`, `share_target` → `GET /rezepte/importieren?url=…`
- [x] **F.4** Icons: `apple-touch-icon.png` (180×180), `icon-96`, `icon-144`
- [x] **F.5** `public/sw.js`: `CACHE_NAME` v3, `/einkaufsliste` im Precache, `/api/*` bleibt network-only
- [x] **F.6** Geteilte Primitive: `Modal`-Variante `sheet`, `navGroups` nach `components/layout/nav-items.tsx`

### 19.1 Welle 1 – Feature-Streams (A1–A5 parallel)

**A1 – Navigation & Mehr-Menü**
- [x] **A1.1** Breakpoint `lg:` → `md:` in `Sidebar.tsx` und `app/(app)/layout.tsx`
- [x] **A1.2** Tab-Leiste neu belegt: `Rezepte · Suche · [+] · Einkauf · Mehr`, Tap-Targets ≥ 44 px
- [x] **A1.3** Neue Seite `app/(app)/mehr/page.tsx` mit allen übrigen Bereichen, ThemeToggle, Abmelden
- [x] **A1.4** `CreateActionSheet`: `[+]` führt zu Abfotografieren, URL-Import, manuellem Formular
- [x] **A1.5** Sidebar liest ihre Einträge aus `nav-items`

**A2 – Backend: Mehrseiten-OCR**
- [x] **A2.1** `extract_recipes_from_images()` — alle Seiten in **einem** Gemini-Aufruf
- [x] **A2.2** Prompt führt aufeinanderfolgende Seiten zu **einem** Rezept zusammen
- [x] **A2.3** `routers/ocr.py`: `image_ids: list[UUID]` (1–10), Eigentumsprüfung je Bild
- [x] **A2.4** Pytest gegen echte Postgres: Fremdbild 403, unbekannte ID 404, zwei Seiten → ein Rezept

**A3 – Frontend: Scan-Flow**
- [x] **A3.1** Route `rezepte/scannen`, kamera-first (`capture="environment"`) plus Galerie-Weg
- [x] **A3.2** Seitenliste mit Thumbnails, Reihenfolge ändern, Seiten löschen
- [x] **A3.3** `lib/images/downscale.ts`: Canvas-Downscaling (max. 2000 px, JPEG q0.85) vor dem Upload
- [x] **A3.4** Upload je Seite mit Fortschritt, danach **ein** OCR-Aufruf über alle `imageIds`
- [x] **A3.5** `api/ai/ocr/route.ts`: zod auf `imageIds` (1–10), `imageId` bleibt gültig
- [x] **A3.6** Ergebnis in `OcrMultiPreview`; Kamera-Button in `ImageUploadZone`

**A4 – URL-Import unterwegs**
- [x] **A4.1** `UrlImportDialog` als Sheet, `inputMode="url"`, `autocomplete`, `autoCapitalize="none"`
- [x] **A4.2** Knopf „Aus Zwischenablage einfügen"
- [x] **A4.3** Seite `rezepte/importieren` liest `?url=` und startet den Import vorbefüllt
- [x] **A4.4** Text der iOS-Kurzbefehl-Anleitung (`lib/pwa/ios-shortcut.ts`), gerendert auf `/mehr`

**A5 – Einkaufsliste offline + Sync**
- [x] **A5.1** `lib/offline/db.ts` auf `DB_VERSION 3`, Stores `shoppingList` + `pendingOps`
- [x] **A5.2** `lib/offline/shopping-sync.ts`: `queueOp()`, `flushQueue()`, `sendOrQueue()`
- [x] **A5.3** `ShoppingListClient` nutzt den Wrapper statt roher `fetch`-Aufrufe
- [x] **A5.4** Hydration aus IndexedDB, danach Revalidierung gegen das Netz
- [x] **A5.5** Replay bei `online` und Fokus, Last-Write-Wins je Item, dauerhafte Fehler verwerfen
- [x] **A5.6** `OfflineIndicator` mit Zähler; Unit-Tests der Queue

### 19.2 Welle 2 – Seiten-Sweep (B1–B3 parallel)
- [x] **B1** Rezepte-Bereich: Liste, Detail, Neu, Bearbeiten, Kochmodus, `components/recipes/**`
- [x] **B2** Planen & Entdecken: Wochenplan, Sammlungen, Suche, Vorschläge, Bildergalerie
- [x] **B3** Admin, Einstellungen, Auth-Seiten, Offline-Seiten, Werkzeuge, Dashboard
- [x] **B0** `PageHeader` (`sticky top-0`) gegen die iOS-Statusleiste geprüft — keine Kollision
- [x] **B4** Liste der geänderten Seiten an C1 gemeldet

### 19.3 Welle 3 – Tests & Dokumentation (C1 ∥ C2)

**C1 – Playwright-Mobile-Suite**
- [x] **C1.1** `playwright.config.ts`: Projekte `mobile-safari` (iPhone 14), `mobile-chrome` (Pixel 7), `tablet` (iPad gen 7); `chromium` bleibt unverändert
- [x] **C1.2** `tests/mobile-navigation.spec.ts`: jede Route rein per Antippen erreichbar; je Seite kein Überlauf, Tippziele ≥ 44 px, Felder ≥ 16 px
- [x] **C1.3** `tests/mobile-erfassen.spec.ts`: `[+]`-Sheet zu allen drei Zielen; zwei Bilder → **ein** OCR-Aufruf mit zwei `imageIds`
- [x] **C1.4** `tests/mobile-import.spec.ts`: Share-Target füllt den URL-Dialog vor
- [x] **C1.5** `tests/mobile-einkaufsliste.spec.ts`: offline abhaken → Haken bleibt → online → serverseitig sichtbar

**C2 – Dokumentation**
- [x] **C2.1** README: Abschnitt „Mobile & PWA" (Installation, Navigation, Scan-Flow, Android-Share-Target, iOS-Kurzbefehl, Offline-Einkaufsliste, Touch-Konventionen), erweiterte Test- und Troubleshooting-Abschnitte
- [x] **C2.2** `tasks/todo.md`: diese Phase mit allen Checkboxen aus `SPEC_1.md`
- [x] **C2.3** `SPEC_1.md`: Tracker aktualisiert, Review-Abschnitt je Stream gefüllt

### 19.4 Welle 4 – Gesamt-Verifikation (D)
- [x] **D.1** `npm run build` + `npm run lint`
- [x] **D.2** Kompletter Playwright-Lauf über alle vier Projekte inkl. der 19 Bestands-Specs
- [x] **D.3** `uv run pytest` gegen eine echte Postgres-Instanz
- [x] **D.4** Branch pushen → Vercel-Preview-URL (HTTPS ist Pflicht für Kamera und Service Worker)
- [x] **D.5** Manuelle iPhone-Checkliste (Installieren, Icon, Tab-Leiste über dem Home-Indicator, zweiseitiges Rezept abfotografieren, URL importieren, Einkaufsliste im Flugmodus, alle Bereiche über „Mehr")
- [x] **D.6** Ehrliche Gesamtbewertung + Freigabe einholen, erst dann Merge nach `main`
- [x] **D.7** ⚠️ **Render-Branch zurückstellen:** `rezeptmeister-api` steht für die Abnahme auf `feature/mobile-pwa` statt `main`. Unmittelbar nach dem Merge zurückstellen.

---

## Phase 20 – UX-Verbesserungen: Home mobil, smarte Suche, Aktions-Design, KI-Qualität

**Quelle:** Vier im Betrieb aufgefallene Schwächen, im Interview mit dem Nutzer präzisiert.
**Branch:** `feature/ux-verbesserungen`.

### 20.1 Rückweg aufs Dashboard (mobil)
- [x] **20.1.1** `components/layout/HomeLink.tsx`: runder Marken-Knopf, 44 px Tippziel, `md:hidden`, auf `/` unsichtbar
- [x] **20.1.2** `ChefHatIcon` aus `Sidebar.tsx` nach `nav-items.tsx` gezogen — eine Quelle für Sidebar und HomeLink
- [x] **20.1.3** `PageHeader` mit Prop `showHome` (Vorgabe `true`) — deckt Rezepte, Bilder, Vorschläge, Werkzeuge, Einstellungen, Mehr, Importieren, Scannen ab
- [x] **20.1.4** Eigene Seitenköpfe nachgezogen: Einkaufsliste, Wochenplan, Sammlungen, Suche
- [x] **20.1.5** Detailseiten mit Zurück-Pfeil bewusst ausgenommen (Rezeptdetail, Kochmodus, Bearbeiten)

### 20.2 Smarte Suche (Präfix, Tippfehler, Zutaten)
- [x] **20.2.1** Migration `0004_smart_search.sql`: `pg_trgm`, `rm_normalize()` (IMMUTABLE), GIN-Trigramm-Indizes auf normalisiertem Titel und Zutatennamen; `db/init.sql` gleichgezogen
- [x] **20.2.2** `lib/recipes/search-query.ts`: `buildPrefixTsQuery`, `normalizeForSearch`, `escapeLike`, an echten Daten kalibrierte Schwellen
- [x] **20.2.3** `lib/recipes/list.ts`: Suche über vier Wege (Präfix-Volltext, Teilzeichenkette, `word_similarity`, Zutatentreffer), gewichtete Relevanzsortierung
- [x] **20.2.4** Sortierung schaltet bei beginnender Suche selbst auf Relevanz (Suche und Rezeptliste), Debounce 400 → 250 ms
- [x] **20.2.5** Unit-Tests `search-query.test.ts` + Integrationstest gegen echte PostgreSQL (`search.integration.test.ts`)

### 20.3 Aktions-Design app-weit vereinheitlicht
- [x] **20.3.1** `buttonClasses()` aus `Button.tsx` ausgelagert
- [x] **20.3.2** `LinkButton` — behebt `<button>` in `<a>` (Dashboard, Rezeptliste, Rezeptdetail)
- [x] **20.3.3** `ActionGrid` / `ActionTile` — gleichbreite Kacheln
- [x] **20.3.4** `ActionBar` — Aktionsreihen brechen auf dem Handy nicht mehr ungleichmässig um
- [x] **20.3.5** Angewendet: Dashboard-Schnellaktionen, Rezeptliste, Einkaufsliste, Sammlungsdetail, Rezeptdetail, Bildergalerie-Filter

### 20.4 KI-Vorschläge: Geschmacksprofil, Saison, Substanz
- [x] **20.4.1** `lib/ai/taste-profile.ts`: Sammlung, Favoriten, Bewertungen, Küchen, Vorratskammer, Tags — token-begrenzt, auf der Next.js-Seite gebaut
- [x] **20.4.2** `lib/ai/saison.ts`: Schweizer Saisonkalender je Monat (Europe/Zurich), deterministisch statt geraten
- [x] **20.4.3** `services/suggestion_service.py`: fordernder Prompt mit Sammlung, Saison, Ausschlussliste, Klischee-Verbot, Vielfaltsregeln
- [x] **20.4.4** Antwortschema erweitert: `why_it_fits`, `highlight`, `key_ingredients`, `missing_ingredients`, `cuisine`, `category`
- [x] **20.4.5** Qualitätsschranke: Prüfung → genau ein Nachschlag mit benannten Beanstandungen → notfalls filtern statt Ausschuss
- [x] **20.4.6** Deterministische Nachbearbeitung (`normalize_suggestions`) für Schwierigkeit und Zeit
- [x] **20.4.7** `max_output_tokens` für das grössere Schema; Proxy-Zeitgrenze 30 s → 90 s wegen des möglichen zweiten Durchgangs
- [x] **20.4.8** Anzeige: Vorschlagskarte mit Begründung, Besonderheit, Zutaten-Chips (habe/fehlt); Tagesvorschlag zeigt Begründung
- [x] **20.4.9** `exclude_titles`: erneutes Vorschlagen liefert Neues; Feldname `time_minutes` → `time_estimate_minutes` im Tagesvorschlag berichtigt
- [x] **20.4.10** `tests/test_suggest_routes.py`: 25 Tests zu Prompt, Schranke, Nachschlag, Route

### 20.5 Tests
- [x] **20.5.1** Unit: `search-query.test.ts`, `saison.test.ts` (Frontend, vitest)
- [x] **20.5.2** Integration: `search.integration.test.ts` gegen echte PostgreSQL, überspringt sich ohne DB
- [x] **20.5.3** E2E: `tests/phase-20.spec.ts` (16 Tests) + Ergänzung in `tests/mobile-navigation.spec.ts`
- [x] **20.5.4** Regressionslauf: 229 Chromium-E2E, 48 Mobile/Tablet, 83 Pytest, 155 Vitest, `npm run build`

### 20.6 Nacharbeiten aus dem Betrieb
- [x] **20.6.1** Service Worker: `CACHE_NAME` auf v4 — die vorgehaltene Kopie von `/einkaufsliste` wäre sonst offline auf dem Stand vor Phase 20 geblieben
- [x] **20.6.2** Sichtbarer Hinweis auf neue Versionen (`lib/pwa/sw-update.ts`, `ServiceWorkerRegistration.tsx`): Erkennung, Hinweis, Übernahme auf Tippen, Prüfung beim Start und bei Rückkehr in den Vordergrund
- [x] **20.6.3** `sw.js` übernimmt nicht mehr ungefragt (kein `skipWaiting` beim Installieren) — Übernahme nur auf Nachricht `SKIP_WAITING`
- [x] **20.6.4** Modell-Deprecation behoben: `gemini-2.5-flash` → `gemini-3.6-flash`, `gemini-2.5-flash-image` → `gemini-3.1-flash-image`. Google hatte die 2.5er-Reihe für neue Schlüssel abgeschaltet; betroffen waren Vorschläge, Rezeptgenerierung, Skalierungshinweise, Nährwerte, Websuche, URL-Import und Bildgenerierung
- [x] **20.6.5** `thinking_level="low"` für Vorschläge: 40 s → 10 s; bei `high` lief das Token-Budget vor der Antwort leer. `max_output_tokens` auf 16384 angehoben
- [x] **20.6.6** Kochmützen-Icon neu gezeichnet — der alte Pfad war der eines aufgeschlagenen Buchs und sah aus wie ein Regenschirm; im Sidebar-Quadrat fehlte zudem die Vordergrundfarbe (fast schwarz auf Terrakotta)
- [x] **20.6.7** Seitenkopf enger gesetzt, damit der Titel neben dem Home-Knopf nicht abgeschnitten wird
- [x] **20.6.8** Tests: `sw-update.test.ts` (10 Unit), `phase-20-update.spec.ts` (5 E2E)

- [x] **20.6.9** Weg zurück auf den Home-Bildschirm: `lib/pwa/install-hint.ts` (Plattform- und Standalone-Erkennung, rein und getestet), `install-store.ts` (`useSyncExternalStore`), `InstallHint` auf dem Dashboard (nur im Browser, 30 Tage wegtippbar), `InstallGuide` dauerhaft unter *Mehr* mit Status «Bereits abgelegt». Anlass: zwei iPhones verloren das Symbol, ohne dass die App eine Erklärung oder einen Rückweg anbot
- [x] **20.6.10** Tests dazu: `install-hint.test.ts` (16 Unit), `mobile-install.spec.ts` (7 E2E auf iPhone, Pixel und iPad)


## Phase 21 – Kochhistorie, strukturierte Schritte, Backup, KI-Wochenplan, Ersatz-Assistent

**Quelle:** Feature-Vergleich mit Paprika/Mela/Crouton/Samsung Food; fünf vom Nutzer ausgewählte Verbesserungen, dazu ein Bugbericht der Nutzerin (URL-Import → «Validierungsfehler» beim Speichern).
**Branch:** `feature/kochhistorie-schritte-backup-wochenplan`.

### 21.0 Bugfix: «Validierungsfehler» beim Speichern nach URL-Import
- [x] **21.0.1** Wurzel: Extraktionen (URL/OCR/KI) gingen unnormalisiert an `POST /api/recipes` — `difficulty` «Einfach»/«leicht» (Backend `Optional[str]`), Menge 0, leere Zutatennamen, >20 oder >50 Zeichen lange Tags, ungerundete Zeiten; das Select zeigte den ungültigen Wert nicht einmal an, der Client verwarf die `details` des Servers
- [x] **21.0.2** `lib/recipes/from-extraction.ts`: `toRecipePayload()` normalisiert deterministisch auf `recipeBodySchema` (Schwierigkeits-Synonyme, Mengen, Namen, Tags, Limits, Rundung) und prüft sich selbst gegen das Schema; `formatValidationDetails()` nennt das betroffene Feld auf Deutsch
- [x] **21.0.3** `OcrPreviewPanel.tsx` und `RecipeSuggestions.tsx` bauen den Body nur noch darüber; Schwierigkeit wird beim Öffnen normalisiert, damit das Select stimmt
- [x] **21.0.4** Backend: `OcrResult.difficulty` als `Literal["einfach","mittel","anspruchsvoll"]` — Geminis Structured Output erzwingt den Wertebereich (OCR, URL-Import, Rezeptgenerierung)
- [x] **21.0.5** Tests: `from-extraction.test.ts` (13 Unit), Pytest (Literal-Ablehnung, JSON-LD → `None`), E2E mit gestubbtem Import (difficulty «Einfach», Menge 0, 25 Tags → speichert)

### 21.1 Kochhistorie
- [x] **21.1.1** Tabelle `recipe_cook_logs` (tagesgenau, Zurich-Datum): `schema.ts`, `drizzle/0005_recipe_cook_logs.sql` + Journal, `db/init.sql`, SQLAlchemy-Spiegel, Alembic `0003_recipe_cook_logs`
- [x] **21.1.2** API `GET/POST /api/recipes/[id]/gekocht`, `DELETE …/gekocht/[logId]` (Zukunftsdaten abgelehnt, nur eigene Einträge)
- [x] **21.1.3** `lib/format.ts`: `relativeDate()` (aus `NotesPanel` ausgelagert, kalendertaggenau) und `zurichDateISO()` (aus dem Dashboard ausgelagert)
- [x] **21.1.4** `CookLogPanel.tsx` in der Detailansicht: «Heute gekocht», «Anderes Datum…», Liste mit Entfernen; Kochmodus «Fertig» fragt «Als gekocht eintragen?» (Nein → nur beenden)
- [x] **21.1.5** Rezeptkarte «3× gekocht» (`cookCount` in `lib/recipes/list.ts`), Dashboard-Widget «Zuletzt gekocht» + «Lange nicht mehr gekocht» (≥2× gekocht, >60 Tage)
- [x] **21.1.6** Geschmacksprofil `haeufigGekochteTitel` (Next + Backend-Prompt «wird tatsächlich gekocht»)
- [x] **21.1.7** Tests: `format.test.ts`, `cook-log.integration.test.ts` (echte Postgres: Zähler, Profil, Cascade), Pytest Prompt, 3 E2E

### 21.2 Strukturierte Schritte mit Zutaten-Verknüpfung
- [x] **21.2.1** `lib/cooking/link-ingredients.ts`: längenerhaltende Normalisierung, beidseitiges Stemming (Plurale, Irregulare, Umlaut-Plurale), Komposita (Vollkornmehl, Knoblauchzehen), Qualifier/Einheiten-Filter, «und»-Splits, längster Treffer gewinnt, überlappungsfrei
- [x] **21.2.2** `lib/cooking/step-segments.ts` (Timer gewinnen, Timer-Indizes stabil), `lib/cooking/scale.ts` (ersetzt zwei duplizierte `scaledAmount`)
- [x] **21.2.3** Kochmodus: Inline-`<mark>` mit skalierter Menge, Panel «Zutaten für diesen Schritt», Overlay «In den Schritten» / «Weitere Zutaten»; alles memoisiert
- [x] **21.2.4** Detailseite: Zubereitung als nummerierte Schritte (gleicher Parser wie Kochmodus) mit Zeile «Zutaten: …»
- [x] **21.2.5** Tests: `link-ingredients.test.ts` (22), `step-segments.test.ts` (4), 2 E2E, Phase-13-Regression grün

### 21.3 Daten-Export und Backup
- [x] **21.3.1** `lib/backup/schema.ts` (zod, baut auf `recipeBodySchema` auf — eine Quelle für Export und Import), `serialize.ts` (rein), `duplicates.ts`
- [x] **21.3.2** `lib/recipes/create.ts`: Cascade-Insert aus `POST /api/recipes` ausgelagert (`createRecipe`), Embedding-Anstoss als `scheduleTextEmbeddings` (sequenziell mit Abstand für den Import)
- [x] **21.3.3** `GET /api/export` (AUTH_LIMIT, `Content-Disposition`), `POST /api/import` (20 MB, Duplikat-Skip Titel+Zutaten, ID-Mapping für Sammlungen/Plan/Einkauf, eine Transaktion, Embeddings via `after()`)
- [x] **21.3.4** `BackupPanel.tsx` unter Einstellungen «Daten & Backup»: Download, Datei lokal validieren, Bestätigung mit Zusammenfassung, Ergebnis mit Zählern
- [x] **21.3.5** Tests: `serialize.test.ts` (10), 2 E2E (Download → Re-Import überspringt → geändertes Backup importiert samt Kochlog/Notiz; fremde Datei 400)

### 21.4 KI-Wochenplan-Generator
- [x] **21.4.1** `lib/ai/plan-candidates.ts`: bis 120 Kandidaten mit Bewertung + Kochhistorie (Subqueries), ohne Dessert/Getränke/Backen, `isVegetarian` aus Tags, kompakte Drahtform mit Index statt UUID, `mapPlanEntries()` zurück
- [x] **21.4.2** Backend `services/plan_week_service.py` + `POST /ai/plan-week`: fordernder Prompt, `find_plan_issues` (Slots, Indizes, Doppelbelegung/Reste, Vegi-Defizit, Werktagszeit, Küchen-Nachbarschaft, neue Vorschläge), ein Nachschlag, `repair_plan`/`fill_remaining` deterministisch — nie ein Teilplan
- [x] **21.4.3** `POST /api/ai/plan-week` (AI_LIMIT, belegte Slots abziehen, Saison, 90 s) und `POST /api/meal-plans/bulk` (Transaktion, `recipeOwnerConditionMany`, skip/overwrite)
- [x] **21.4.4** `PlanWeekDialog.tsx` (Sheet): Tage/Mahlzeiten-Chips (Standard Mo–So, nur Abendessen), Vegi, Max-Minuten, Küchen abwechseln, Reste, Überschreiben, neue Vorschläge, Wunsch → Vorschau mit Begründung, Badges, Entfernen → Übernehmen; Button «KI-Wochenplan» nur mit Schlüssel aktiv
- [x] **21.4.5** Tests: Pytest `test_plan_week.py` (27), `plan-candidates.test.ts` (5), E2E Bulk-Endpunkt, gestubbter Dialogfluss, Live-Test gegen Gemini (`GEMINI_TEST_KEY`, Sperre)

### 21.5 Ersatz-Assistent
- [x] **21.5.1** Backend `services/substitution_service.py` + `POST /ai/substitute`: genau drei Ersatz mit Menge (CH-Einheiten), Wirkung, Vertrauen; `normalize_substitutes`
- [x] **21.5.2** `_utils.map_gemini_error()`: Quota → 429 «Kontingent erschöpft», ungültiger Schlüssel → 400 — als kuratiertes `detail`-Objekt; `proxyAiRequest` reicht nur diese Form durch
- [x] **21.5.3** `POST /api/ai/substitute`, `SubstitutionDialog.tsx` (Grund-Chips, eigener Grund, Karten, «auf die Einkaufsliste»); «Ersatz»-Knopf je Zutat in Detailansicht, Kochmodus-Panel und -Overlay (nur mit Schlüssel; Seiten liefern `hasApiKey`)
- [x] **21.5.4** Tests: Pytest `test_substitute_routes.py` (11), 2 E2E gestubbt (Fluss + 429-Meldung), 1 Live-Test

### 21.6 Tests, Doku, Abschluss
- [x] **21.6.1** `npm run build`, `npm run lint`, `tsc`, Vitest 243/243, Pytest 140/140 gegen echte Postgres
- [x] **21.6.2** Playwright `phase-21.spec.ts` (16 Tests inkl. 2 Live) + Regression phase-3/8/9/10/11/12/13/15/18/20 und mobile-navigation
- [x] **21.6.3** README: Cook History, AI week planner, Ingredients per step, Substitution assistant, Backup & restore, Schema-Tabelle (10), Test-Tabelle, Roadmap
- [x] **21.6.4** Ehrliche Bewertung + Freigabe vor Commit/Merge

---

## Phase 22 – Wünsche als GitHub-Issues

**Ziel:** Die Nutzerin meldet Wünsche und Probleme direkt in der App; sie landen als Issue mit Label `wunsch` im öffentlichen Repo.
**Branch:** `feat/wuensche-github-issues`. **Entscheid:** persönlicher Fine-grained-Token statt GitHub App, keine eigene Tabelle (Status kommt aus GitHub).

- [x] **22.1** `lib/wuensche/`: Schema, Issue-Aufbau (ohne Name/E-Mail, Nutzertext als reiner Text), Status aus `state_reason`
- [x] **22.2** `GET/POST /api/wuensche`: Anmeldung, Zod, `WUNSCH_LIMIT` 5/15 min, 503 ohne Token, 502 bei GitHub-Fehlern
- [x] **22.3** Seite `/wuensche` mit Formular und Statusliste; Eintrag in `nav-items.tsx` (Sidebar und «Mehr»)
- [x] **22.4** `GITHUB_ISSUES_TOKEN` im Sync-Skript (sensitive), in README und CLAUDE.md; in Playwright geleert
- [x] **22.5** Tests: Unit + Route (Vitest), `phase-22.spec.ts`, `mobile-navigation.spec.ts`
- [x] **22.6** Token anlegen und in 1Password ablegen (Dev und Prod), `.env.example` ergänzen
- [x] **22.7** Abnahme mit einem echten Testwunsch (Issue #108): Label gesetzt, Factory übersprungen, Status «Nicht geplant» in der App
- [x] **22.8** Token in Vercel (Production), Freigabe für Commit/Merge erteilt

---

## Querschnittsthemen (begleitend durch alle Phasen)

- [x] Alle UI-Texte durchgehend Deutsch (Schweizer Schreibweisen: "ss" statt "ß")
- [x] Schweizer Masseinheiten überall konsequent einsetzen
- [x] KI-Funktionen immer mit "Bitte API-Schlüssel in Einstellungen hinterlegen"-Hinweis sichern
- [x] Playwright-Testdatei für jede Phase anlegen (`tests/phase-X.spec.ts`) ✅ 22 Testdateien (phase-1 bis phase-21 ohne phase-19, inkl. phase-1b und phase-20-update) + 5 Mobile-Specs (`tests/mobile-*.spec.ts`) aus Phase 19
- [x] Frontend-Design-Skill für alle neuen Seiten/Komponenten aufrufen
- [x] BYOK: API-Schlüssel nie ins Frontend leaken

---

## Review-Sektion

### Phase 18 – Non-Functional & Finalisierung (2026-04-06)

**Alle 11 Punkte implementiert und verifiziert:**

- **Sicherheit:** Rate Limiting (34/37 Routes), Zod-Validierung (32/37 Routes), CSRF via JWT — alles bereits durch Phasen 1–17 abgedeckt.
- **Dark Mode:** next-themes ThemeProvider, 3-State-Toggle (Hell/System/Dunkel) in Sidebar + Einstellungen, ~45 Komponenten mit dark:-Varianten, CSS-Variablen-System mit .dark-Overrides.
- **Barrierefreiheit (WCAG 2.1 AA):** Skip-to-content-Link, Kontrast-Korrekturen (warm-400→warm-500 für sichtbaren Text), alt-Texte auf allen Bildern, aria-expanded auf Einkaufsliste, Fokus-Management.
- **Performance:** next/image in 7 Stellen (mit fill/sizes/priority), next.config.ts mit WebP + deviceSizes, lazy loading für Offline-Bilder.
- **Admin Re-Embedding:** FastAPI POST /admin/re-embed-user (sequenziell mit Rate-Limit-Delay), Next.js Proxy-Route, Admin-Dashboard-Button.
- **Testdaten:** 9 Schweizer Rezepte in db/seed.sql (Züri Geschnetzeltes, Birchermüesli, Rösti, Käseschnitten, Apfelwähe, Älplermagronen, Basler Mehlsuppe, Bündner Gerstensuppe, Vermicelles).
- **Dokumentation:** Vollständiges README.md (deutsch, 11 Abschnitte inkl. Deployment für Vercel/Railway/Supabase).
- **E2E-Test:** phase-18.spec.ts mit 8 seriellen Tests (Full Journey: Registrierung → Freigabe → Login → Rezept → Suche → Einkaufsliste → Wochenplan → Aufräumen).
- **Build:** `npm run build` ✅ (47/47 Seiten, 0 Fehler).

### Phase 19 – Mobile-Tauglichkeit (PWA), Wellen 0–3 (2026-08-28)

Wellen 0–3 umgesetzt; die ausführlichen Review-Einträge je Stream stehen in `SPEC_1.md` Abschnitt 11.

- **Welle 3 / C1:** Playwright bekommt drei Geräteprojekte (iPhone 14, Pixel 7, iPad gen 7) neben dem
  unveränderten `chromium`-Projekt; die Trennung läuft über den Dateinamen, damit die Bestands-Specs
  nicht auf Viewports laufen, für die sie nie geschrieben wurden. 4 neue Specs, 97 Mobile-Tests grün.
- **Welle 3 / C2:** README um „Mobile & PWA" erweitert (Installation, Navigation, Scan-Flow,
  Share-Target, iOS-Kurzbefehl, Offline-Einkaufsliste, Touch-Konventionen) plus vier neue
  Troubleshooting-Einträge; diese Phase mit allen Checkboxen aus `SPEC_1.md` ergänzt.
- **Von der Suite gefundene Produktfehler** (behoben, in `SPEC_1.md` einzeln ausgewiesen): WebKit
  ignoriert Höhe und Innenabstand an `<select>` — alle Auswahllisten waren auf iPhone/iPad 24 px
  statt 44 px hoch; Sidebar-Einträge auf dem iPad 40 px; Portionen-Plus/Minus 28 px; das
  Filterformular unter `/vorschlaege` durchgehend unter dem Tippziel-Mass.
- **Welle 4 (D.1–D.3):** Alle drei automatisierten Tore grün — Build/Lint/`tsc`/Vitest, Playwright 310 passed / 0 failed / 9 skipped von 319 über alle vier Projekte, `uv run pytest` 58/58 gegen die echte Postgres ohne Skips. Die 9 Skips sind ausschliesslich layoutbedingt (Sidebar-Test auf den Handys, Tab-Leiste und `[+]`-Sheet auf dem iPad).
- **D.4:** Branch gepusht, Vercel-Preview `READY`. Preview und Produktion teilen `DATABASE_URL` — die Abnahme läuft auf echten Daten.
- **D.5 (laufend):** Drei Befunde am echten Gerät. (1) `/einstellungen` und `/admin` lagen ausserhalb der Route-Gruppe `(app)` und hatten deshalb keine Navigation — auf dem Handy eine Sackgasse; jetzt behoben, plus neuer Test „Von jeder Seite führt ein Weg zurück" (gegen den alten Stand gegengeprüft). (2) Mehrseitiges OCR scheiterte auf der Preview mit „Ungültige Eingabedaten" — kein Codefehler: Render deployte aus `main`, wo das Backend nur `image_id` kennt. Nach Umstellung des Render-Branches **bestätigt: zwei Kochbuchseiten → ein Rezept mit den Zutaten beider Seiten**; damit ist die seit Welle 1 offene A3-DoD erbracht. (4) Im URL-Import verlor das Adressfeld nach dem ersten Buchstaben den Fokus — Wurzel in `Modal.tsx`: Erstfokus und Tastatur-Falle lagen in einem Effekt mit `onClose` in den Abhängigkeiten, der bei jedem Rendern neu lief. Betraf jedes Modal mit Texteingabe. Behoben, mit Regressionstest. (3) Tab-Leiste sitzt scheinbar unter dem Home-Indicator — nachgemessen: das Safe-Area-Polster wirkt (32 pt Abstand am Gerät gegen 15 pt in der Emulation ohne Safe Area), der Indicator liegt nur über dem Hintergrund der Leiste. Kein Fehler.
- **Flaky Bestands-Tests stabilisiert (auf Anweisung):** keiner war zufällig. (a) Echter Produktfehler — eine gleichzeitig laufende Listen-Aktualisierung überschrieb einen frisch gesetzten Haken; behoben mit Schreibzähler in `shopping-sync.ts`, deterministischer Regressionstest. (b) Dateiübergreifender KI-Schlüssel ohne Ausschluss; neuer besitzbewusster Mutex `tests/helpers/shared-lock.ts`. (c) Gemini-503 unter Last; begrenzte Wiederholung nur für 5xx in `tests/helpers/live-ai.ts`. Nachweis: 6× 60/60 in der vorher reissenden Kombination, gesamte Suite 319/0/0.
- **D.5 abgeschlossen:** alle Punkte am iPhone bestätigt.
- **D.6/D.7 erledigt:** Freigabe erteilt, Merge `40cc12b`, Render zurück auf `main`, beide Deploys auf demselben Commit live. Phase 19 abgeschlossen.

### Phase 21 – Kochhistorie, Schritte, Backup, KI-Wochenplan, Ersatz (2026-08-30)

- **Bugfix zuerst:** Der gemeldete «Validierungsfehler» nach URL-Import hatte keine einzelne Ursache, sondern eine fehlende Schicht: alles, was Gemini/JSON-LD lieferte, ging ungefiltert an das strikte Rezept-Schema. Behoben mit einer Normalisierungsfunktion, die sich selbst gegen das Schema prüft, plus Literal im Backend-Schema und sichtbaren Feldmeldungen. Vorher war der Fehler nicht diagnostizierbar, weil der Client die Server-`details` verwarf.
- **Deterministisch vor KI:** Schritt↔Zutaten-Verknüpfung, Backup-Duplikate, Wochenplan-Reparatur und Ersatz-Nachbearbeitung sind alle in reinem Code — die KI wählt, der Code prüft und garantiert. Der Wochenplan liefert deshalb nie einen Teilplan, auch wenn das Modell zweimal daneben liegt.
- **Refactors nur, wo der Auftrag sie brauchte:** `createRecipe`/`scheduleTextEmbeddings` (für den Import), `scaleAmount` (drei Kopien), `relativeDate`/`zurichDateISO` (zwei Kopien). Verhalten der bestehenden Routen unverändert.
- **Gemini-Fehler:** Kontingent vs. ungültiger Schlüssel sind jetzt unterscheidbar — nur über das neue kuratierte `detail`-Objekt, bestehende Endpunkte unverändert.
- **Bewusst nicht gemacht:** Bilder werden nicht ins Backup gepackt (Entscheid: JSON + Verweise). Der Phase-20-Review-Eintrag fehlt weiterhin.
- **Vorbestehende Fehler, auf Anweisung behoben (Grundsatz: gesehene Fehler werden gelöst, nicht nur gemeldet):** (1) Hydration-Fehler auf `/offline` — `useOfflineUserId` las `localStorage` im ersten Render, der Server hatte nichts → «Keine Rezepte» gegen «Laden…»; jetzt `useSyncExternalStore` mit Server-Snapshot `null` und `resolved`-Flag, die Seite behauptet vor der Hydration nichts. (2) `mobile-navigation` «Rezept-Detail … Mobil-Kriterien» scheiterte in WebKit deterministisch nach einem Besuch von `/offline` (`page.evaluate: Load failed` — ein Vollreload des Dev-Servers nach frisch kompilierter Route bricht das laufende `fetch` im Dokument ab); Helfer auf `page.request` umgestellt, unabhängig vom Dokument. (3) `db/init.sql` enthielt `CREATE INDEX idx_ingredients_recipe_id` zweimal — mit `ON_ERROR_STOP` hätte jede frische `docker compose`-Initialisierung dort abgebrochen (Trigger danach gefehlt); Duplikat entfernt und `init.sql` gegen eine frische Datenbank verifiziert (33 Indizes, alle Trigger).
- **Nachweis:** Build/Lint/tsc grün, Vitest 243/243, Pytest 140/140 (echte Postgres), Playwright phase-21 16/16 (2 davon live gegen Gemini, lokales FastAPI auf :8000), Regression phase-3/8/9/10/11/12/13/15/17/18/20 und Mobile-Suiten (`mobile-navigation`, `mobile-install`) über alle vier Projekte 91/91 grün.

---

*Erstellt: 2026-04-04*