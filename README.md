# Rezeptmeister

**AI-powered recipe management for the Swiss market.**  
*Bring Your Own Key (BYOK) — your API keys, your data, your privacy.*

[![Next.js 16](https://img.shields.io/badge/Next.js-16.4.6-black?logo=nextdotjs)](https://nextjs.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.165+-009485?logo=fastapi)](https://fastapi.tiangolo.com)
[![PostgreSQL + pgvector](https://img.shields.io/badge/PostgreSQL-16%2Bpgvector-4169E1?logo=postgresql)](https://www.postgresql.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

---

## Overview

Rezeptmeister is a full-stack recipe management app tailored for Swiss home cooks. It features AI-powered search, OCR recipe import, meal planning, offline mode, and a full cooking assistant — all powered by the API keys you provide. Keys are encrypted at rest and never sent to the browser.

All 22 implementation phases are complete with Playwright E2E, Vitest unit, and Pytest integration test coverage.

---

## Table of Contents

- [Quick Start](#quick-start)
- [Features](#features)
- [Mobile & PWA](#mobile--pwa)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Local Development](#local-development)
- [Environment Variables](#environment-variables)
- [Testing](#testing)
- [Production Deployment](#production-deployment)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Roadmap](#roadmap)

---

## Quick Start

### Prerequisites

| Tool | Minimum Version |
|------|----------------|
| Docker & Docker Compose | Docker 24+ |
| Node.js & npm | Node 22.13+ (CI and Vercel run Node 24; ESLint 10 needs `^20.19 \|\| ^22.13 \|\| >=24`, Vitest 5 `^22.12 \|\| ^24 \|\| >=26`) |
| Python & uv | Python 3.12+ (backend dev only; production image is `python:3.12-slim`) |

### Setup (60 seconds)

```bash
# 1. Clone
git clone https://github.com/hwitzthum/rezeptmeister.git
cd rezeptmeister

# 2. Generate secrets
cp .env.example .env                 # read by docker compose (DB_PASSWORD, INTERNAL_SECRET)
cp .env.example frontend/.env.local  # read by Next.js
# Fill in the secrets:
#   DB_PASSWORD=$(openssl rand -hex 16)          # root .env — use the same password in DATABASE_URL
#   NEXTAUTH_SECRET=$(openssl rand -base64 48)
#   ENCRYPTION_KEY=$(openssl rand -hex 32)       # must be exactly 64 hex chars
#   INTERNAL_SECRET=$(openssl rand -hex 32)      # identical in both files

# 3. Start PostgreSQL + pgvector + FastAPI backend
docker compose up -d
# Wait ~30 s for health checks to pass

# 4. Load Swiss test recipes
docker compose exec -T db psql -U rezeptmeister -d rezeptmeister < db/seed.sql

# 5. Install frontend deps and apply migrations
cd frontend
npm install
npx drizzle-kit migrate

# 6. Start frontend dev server
npm run dev  # http://localhost:3001
```

### Seed Accounts

| Role | Email | Password |
|------|-------|----------|
| Admin | `admin@rezeptmeister.ch` | `Rezeptmeister1!` |
| Test user | `test@rezeptmeister.ch` | `test1234` |

> **Port note:** Port 3000 is reserved for open-webui (Ollama). Rezeptmeister runs on **3001** (frontend) and **8100** (FastAPI on the host — port 8000 is taken by the always-on Rautaki router; inside the container FastAPI still listens on 8000; not published by Docker Compose; see [Access FastAPI Swagger Docs](#access-fastapi-swagger-docs)).

---

## Features

### Core Recipe Management

- **CRUD:** Create, edit, delete recipes with rich metadata (category, cuisine, difficulty, prep/cook time, source)
- **Inline title edit:** Pencil icon on the recipe hero renames a recipe in place (Enter saves, Escape cancels) — no trip through the full edit form (`PATCH /api/recipes/[id]`)
- **Ingredients:** Dynamic list with Swiss units — g, kg, ml, dl, l, EL, TL, KL, Msp., Prise, Stk., Bund, Pkg., Scheibe, Dose, Becher, Pfd.
- **Ingredient groups:** «Gruppe» button on each ingredient row in the editor sets a group label (e.g. «Für die Sauce», with suggestions from groups already used in the recipe); the recipe page lists ingredients under one heading per group, ungrouped ones first
- **Portions:** Live recalculation of ingredient amounts with AI hints for extreme scaling (spices, bake times)
- **Favorites:** One-click toggle with dedicated filter
- **Autocomplete:** Category, cuisine, and tag suggestions as you type

### Search & Discovery

| Mode | How it works |
|------|-------------|
| Full-text | PostgreSQL `tsvector` (German config, weighted A/B/C fields) **plus prefix matching, typo tolerance and ingredient hits** — see below |
| Semantic | Gemini Embedding 2 (3072-dim) via pgvector cosine distance |
| Hybrid | Reciprocal Rank Fusion combining full-text + vector ranks; the full-text leg also matches the auto-generated **tags** (substring, umlaut-normalised, typo-tolerant, also when the tag sits inside a whole sentence) |
| Cross-modal | Upload an image → find visually similar recipes |
| Ingredient match | Enter what's in your fridge → ranked recipe suggestions |
| Advanced filters | Category, cuisine, diet, difficulty, prep time, tag (dropdown of all stored tags with counts, `?tag=` in the URL) |

**Full-text search matches on five paths at once**, so you rarely have to type a whole word:

| You type | You get | Why |
|----------|---------|-----|
| `zop` | *Butterzopf* | Prefix query — `to_tsquery('german', 'zop:*')` |
| `rischotto` | *Risotto Milanese* | Trigram `word_similarity` above the calibrated threshold |
| `Roesti` / `Rösti` | *Berner Rösti* | Both sides normalised through the `rm_normalize()` SQL function |
| `safran` | *Risotto Milanese* | Match inside the recipe's ingredient names |
| `asia` / `gefluegel` | recipes tagged *Asiatisch* / *Geflügel* | Substring match on the auto-generated tags (normalised like titles) |

Tag typos are tolerated (`asiatich` → *Asiatisch*) through the same trigram `word_similarity` check.

The embedding text (title, description, instructions, cuisine, category, tags) is built by one function on each side — `frontend/src/lib/recipes/embedding-text.ts` and `_build_embedding_text` in the backend — and must stay identical. Recipes embedded before tags were part of the text pick them up on their next edit or via Admin → *Re-Embed All Recipes*.

Ranking is a weighted sum of `ts_rank`, title similarity and ingredient- and tag-hit bonuses. The sort
control switches to **Relevanz** by itself the moment a query starts and back to **Neueste** when
it is cleared — an explicit choice always wins. Requires the `pg_trgm` extension
(migration `0004_smart_search.sql`).

### Image Management

- Drag-and-drop upload, JPEG/PNG/WebP, max 10 MB
- Auto-generated 300×300 WebP thumbnails via sharp
- AI image generation from recipe title + ingredients (Gemini)
- Gallery view with batch assign / batch delete
- Async image embeddings for cross-modal search (never blocks HTTP)

### AI Features

All AI features require a user-provided Gemini API key configured in `/einstellungen`.

When a request fails because of the key, the AI routes return a machine-readable `code` next to the
German `error` text. The OCR flows (`/rezepte/scannen` error banner, `/bilder` toast) then link
straight to `/einstellungen`; the other AI dialogs show the text only:

| `code` | Status | Meaning |
|--------|--------|---------|
| `no_api_key` | 400 | No Gemini key stored for this user |
| `api_key_unreadable` | 500 | Stored key cannot be decrypted (e.g. after an `ENCRYPTION_KEY` change) — re-enter it |
| `invalid_key` | 400 | Google rejected the key (from the backend's `map_gemini_error`) |
| `quota` | 429 | Key's quota exhausted — no settings link, retry later |

| Feature | Description |
|---------|-------------|
| OCR Import | Extract a recipe from a photo (Gemini Pro multimodal); supports multi-photo batches |
| Recipe Suggestions | 5 proposals grounded in **your own collection** — see below |
| Smart Scaling | KI hints when scaling to extreme portions |
| Image Generation | Auto-create recipe photos from title + ingredients. Every request rolls perspective, surface, light, composition, style and dish-appropriate crockery independently (`backend/app/services/image_prompt_service.py`), so a collection's images stay visually distinct; «Neues Bild generieren» always yields a different look |
| URL Import | Parse any recipe website (schema.org/Recipe or AI fallback); auto-converts US ↔ CH units |
| Web Search | Find and import recipes from across the web |
| Nutrition | AI-estimated kcal, protein, fat, carbs, fiber — with manual override |
| Embeddings | Async text + image embeddings (gemini-embedding-2-preview, 3072 dims) |

#### Which models are used

Model names are **not** hardcoded at the call sites — they live in `backend/app/config.py` and can be
overridden per environment (`GEMINI_FLASH_MODEL`, `GEMINI_OCR_MODEL`, …):

| Setting | Model | Used by |
| ------- | ----- | ------- |
| `gemini_flash_model` | `gemini-3.6-flash` | suggestions, recipe generation, scaling hints, nutrition, web search, URL import |
| `gemini_ocr_model` | `gemini-3.1-pro-preview` | photo OCR |
| `gemini_image_gen_model` | `gemini-nano-banana-2.1` | recipe image generation |
| `gemini_embedding_model` | `gemini-embedding-2-preview` | text + image embeddings |

> **Do not change the embedding model casually.** Existing vectors were written in that model's space;
> switching it silently degrades every search result until all recipes are re-embedded via
> Admin → *Re-Embed All Recipes*.

> **Model deprecations surface per API key, not globally.** Google retired the 2.5 series for newly
> created keys while older keys kept working — so the app failed in production with
> `404 … is no longer available to new users` while every local test still passed against an older
> key. If any AI feature suddenly returns *"KI-Dienst momentan nicht verfügbar"*, read the backend
> logs first: the model name is usually the answer.

**Latency and the thinking budget.** Gemini 3 models reason before answering, and those thinking
tokens count against `max_output_tokens`. Measured on the same suggestion request:

| `thinking_level` | Duration | Result |
| ---------------- | -------- | ------ |
| `low` | ~10 s | 5 suggestions |
| default | ~40 s | 5 suggestions |
| `high` | ~51 s | **empty** — the budget was spent thinking before any JSON was produced |

Suggestions therefore run at `thinking_level="low"` (`SUGGEST_THINKING_LEVEL` in
`backend/app/routers/ai.py`) with generous headroom in `max_output_tokens`. Raise the thinking level
only together with the token cap, and measure before shipping.

**How recipe suggestions avoid generic output.** The prompt is built from three things the model
cannot know on its own:

1. **A taste profile** (`frontend/src/lib/ai/taste-profile.ts`) — your recipe titles, favourites,
   best-rated dishes, most frequent cuisines and the ingredients you keep on hand. Nothing already
   in your collection may be proposed. Built on the Next.js side, so FastAPI stays stateless.
2. **The real Swiss season** (`frontend/src/lib/ai/saison.ts`) — a fixed month-by-month calendar of
   produce and culinary occasions (Europe/Zurich). A deterministic fact belongs in code, not in a
   prompt the model has to guess at.
3. **Hard rules** — five different main ingredients and cooking methods, at most one dish per
   cuisine, an explicit ban list of clichés, and one concrete sentence each for *why it fits* and
   *what makes it special*.

Every response is then **checked before it is shown** (`backend/app/services/suggestion_service.py`):
missing fields, dishes already in your collection, internal duplicates or a pile-up of one cuisine
trigger exactly one retry that names the specific faults. If the retry is no better, unusable
entries are filtered out rather than shipped. Tapping *Regenerieren* sends the titles currently on
screen as exclusions, so you get something new.

Each card shows the two sentences of description, **Warum das passt**, **Das Besondere**, and
ingredient chips split into what you already have (green) and what you still need to buy (dashed).

### Notes, Ratings & Cook History

- Attach notes to any recipe (tip, variation, personal, general)
- Star ratings (1–5) with average displayed on recipe cards
- Filter recipe list by note type
- Edit and delete notes inline
- **Cook history:** «Heute gekocht» on the recipe page (any date via «Anderes Datum…»), and a prompt when you finish cooking mode. Recipe cards show «3× gekocht», the dashboard lists what you cooked last and what you have not cooked for more than 60 days, and the AI suggestions weigh what you *actually* cook higher than what you merely saved.

### Meal Planning & Shopping

- **Meal planner:** Weekly calendar, 4 time slots per day (breakfast, lunch, dinner, snack), portion sizes, drag-and-drop reorder
- **AI week planner («KI-Wochenplan»):** plans from *your own* recipes. Pick days (default Mon–Sun) and slots (default dinner only), «davon vegetarisch», max minutes on weekdays, alternate cuisines, use leftovers, optionally allow up to 3 new dishes, plus a free-text wish. Gemini chooses recipe indices from a compact candidate list (favourites, ratings, cook history, season); a deterministic quality gate checks every rule, asks once for a fix, then fills any remaining slot itself — you never get a half plan. Preview with one reason per slot, remove what you dislike, then «Übernehmen» writes all slots in one transaction (`POST /api/meal-plans/bulk`; occupied slots are skipped unless you tick «überschreiben»).
- **Shopping list:** one line per ingredient (name and unit, case- and space-insensitive) with the summed amount, grouped by aisle. Adding an ingredient that is already on your list — by hand, from a recipe or «Was kann ich kochen?» — adds the amount to it and unticks it, because you need it again. Ticking or deleting a line applies to all of its sources; a partly ticked line shows the amount still to buy.
- **Plan → Shopping:** Generate a full shopping list from the week's plan in one click. The same ingredient in several recipes ends up on one line. Generating again for the same week replaces only what the plan added: nothing is counted twice, a recipe removed from the plan takes its amounts with it, and your own entries stay as they are. Deleting a meal-plan entry removes its share immediately.
- **Manual entries:** Add custom items to the shopping list. Renaming an item to one that is already on the list is rejected with «… steht bereits auf der Einkaufsliste.» (409).

### Collections

- Create named cookbooks with title, description, and cover image
- Drag-and-drop recipe ordering within each collection
- Batch add/remove recipes
- Dedicated collection detail page with recipe grid

### Cooking Assistant

- Full-screen step-by-step mode with Wake Lock API (screen stays on)
- Swipe gestures to advance steps; minimum 18px font for readability
- Integrated per-step timers
- **Ingredients per step:** each step highlights the ingredients it mentions inline with the scaled amount («Zwiebeln (4 Stk.)») and lists them below the step; the overlay separates «Weitere Zutaten» that no step mentions. Fully deterministic (German stemming, compounds like Vollkornmehl/Knoblauchzehen, longest match wins) — no AI call, works offline. The recipe page renders the same numbered steps with a «Zutaten: …» line each.
- **Substitution assistant («Ersatz»):** next to any ingredient on the recipe page or in cooking mode. Pick a reason (missing, vegan, lactose-free, gluten-free or free text) and get exactly three substitutes with amount, effect on texture/taste/time and a confidence badge; the original can go straight to the shopping list. Quota-exhausted and invalid-key errors are now reported as such instead of a generic 502.
- Ingredients overlay accessible mid-session

### Export & Sharing

- Print-optimized CSS with configurable options (include image, portions)
- PDF export for single recipes and full collections (`@react-pdf/renderer`)
- Shareable filtered-search URLs
- **Backup & restore (Einstellungen → «Daten & Backup»):** `GET /api/export` downloads one JSON with all recipes, ingredients, notes, cook history, collections, meal plans and the shopping list (images only as path/URL references; never embeddings or keys). `POST /api/import` restores the same format: it *adds* and never overwrites — recipes with identical title and ingredient names are skipped, collections and meal plans are re-linked to the new IDs, occupied meal-plan slots are left alone, and search embeddings are rebuilt in the background. The file is validated locally before you confirm.

### Unit Converter

Built-in Swiss-unit converter with ingredient-aware density (1 cup flour = 125 g, 1 cup sugar = 200 g). Accessible at `/werkzeuge`.

### Dashboard

- Personalized, time-aware welcome greeting
- Recent recipes carousel (last 5 edited)
- Favorites quick access
- AI daily suggestion (if API key is set)
- Shopping list summary and weekly plan preview widgets
- Quick actions: new recipe, image upload, URL import

### Wishes & Problem Reports

Signed-in users report wishes and problems at `/wuensche` (sidebar, or *Mehr* on phones). Each report becomes an issue in this **public** GitHub repository; no GitHub account is needed.

- The issue contains the title, the description, the device type and the app version — never the user's name or e-mail. The form says that the text becomes public.
- User text is reduced to plain text: invisible Unicode characters are removed, no images, hidden HTML comments or links with a disguised target (bare URLs stay clickable), and `@mentions` and `#references` have no effect.
- Every issue gets the neutral label `wunsch`. It does **not** start the factory; that needs the label `ready`, set by hand after reading the issue.
- The list on the same page shows the 100 newest issues labelled `wunsch`, from all users: open = «Offen», closed as completed = «Umgesetzt», closed as not planned or duplicate = «Nicht geplant». Add the label to any other issue to show it there too.
- If sending fails, the text stays in the form. Limit: 5 reports / 15 min per IP.

Requires `GITHUB_ISSUES_TOKEN` (see [Environment Variables](#environment-variables)); without it the page says that reports cannot be sent.

### PWA & Offline Mode

- Service Worker with CacheFirst + NetworkFirst strategies
- Mark individual recipes for offline access (stored in IndexedDB)
- Offline recipe list and detail pages work without a network
- Shopping list stays usable offline — ticks, additions and deletions are queued in IndexedDB and replayed on reconnect
- Installable as a PWA (app manifest, 192/384/512 icons, maskable)
- Android share target: share a recipe link from any app straight into the URL import

See [Mobile & PWA](#mobile--pwa) for installation, the scan flow and the iOS shortcut.

### Dark Mode

- Auto-detects system preference (`next-themes`)
- Three-state toggle: Light / Dark / System
- Warm abgedunkelte palette for reduced eye strain

### Admin Panel

- User list with pending / approved / rejected filters and search
- Approve, reject, change role, delete users — all with confirmation dialogs
- Pagination for large user bases
- Batch re-embed all recipes when switching embedding models; the same job backfills image embeddings for images that have none
- Available at `/admin` (role `admin` required)

---

## Mobile & PWA

Rezeptmeister is built mobile-first and installs as a standalone app on iPhone, Android and iPad.
Every area is reachable **by tapping alone** — no typed URLs.

### Installing

| Device | Steps |
| ------ | ----- |
| **iPhone / iPad** | Open the site in **Safari** (Chrome on iOS cannot install web apps) → Share → **Zum Home-Bildschirm** → **Hinzufügen**. |
| **Android** | Open in Chrome → menu **⋮** → **App installieren** (or accept the install prompt). |
| **Desktop** | Chrome / Edge → install icon in the address bar. |

> **HTTPS is mandatory.** Camera access and the Service Worker are disabled on plain `http://`
> outside `localhost` — a LAN address like `http://192.168.1.20:3001` will silently offer neither.
> Use the Vercel preview URL or a local HTTPS tunnel when testing on a real phone.

### When the home screen icon disappears

A home screen icon can vanish without the app doing anything wrong, and it catches people out
because the app then looks deleted:

| Cause | What happens |
| ----- | ------------ |
| **Settings › Safari › "Verlauf und Websitedaten löschen"** | iOS removes installed web apps along with the site data. This is the usual culprit — the option sits right next to the ones people are told to use. |
| **iCloud home screen sync** | Removing the icon on one device can propagate to another signed in to the same Apple ID. |
| **Restoring a backup / resetting the home screen layout** | Web clips are not restored. |

**No data is lost.** Recipes, images, the shopping list and the meal plan live in Postgres, not on
the device — only the shortcut is gone. The offline copies in IndexedDB are rebuilt the next time a
recipe is marked for offline use.

The app handles this itself rather than leaving people stranded:

- **`InstallHint`** (dashboard) appears only when the app is running in a browser on a phone,
  with the steps for that platform. Dismissing it silences it for 30 days.
- **`InstallGuide`** (*Mehr* → *Unterwegs*) is permanent and stays available even while the app
  **is** installed — that is exactly when someone needs it later, and it shows a
  *"Bereits abgelegt"* badge so the current state is obvious.

Both read one external store (`src/lib/pwa/install-store.ts`) built on `useSyncExternalStore`, so
the server render and the browser render never disagree; the platform and install detection itself
is pure and unit-tested in `src/lib/pwa/install-hint.ts`.

### Navigation

| Width | Navigation |
| ----- | ---------- |
| `< md` (phone) | Fixed bottom tab bar: **Rezepte · Suche · [+] · Einkauf · Mehr**. The `[+]` opens the create sheet; **Mehr** (`/mehr`) lists every remaining area, the theme switch and sign-out. A round chef-hat button at the top left of every main page header leads back to the dashboard (`HomeLink`) — the tab bar is full, and pages that already carry a back arrow are deliberately left out. |
| `≥ md` (tablet, desktop) | Sidebar with the full grouped navigation. The iPad in portrait (768–834 px) gets the tablet layout, not the phone one. |

Navigation entries live in a single source of truth: `frontend/src/components/layout/nav-items.tsx`.
Add a new area there and it appears in the sidebar, the tab bar and the *Mehr* menu at once.

### Capturing a recipe with the camera

`/rezepte/scannen` — reachable via the `[+]` tab → **Rezept abfotografieren**.

1. **Kamera** opens the phone camera directly (`capture="environment"`); **Galerie** picks existing photos.
2. Multiple pages are collected in order, can be reordered or removed, and are downscaled to
   2000 px / JPEG in the browser before upload (a 12 MP photo is otherwise too large for the 10 MB limit).
3. **Rezept erkennen (N Seiten)** uploads each page, then sends **one** OCR request with all
   image ids in page order — up to 10 pages become **one** recipe, not one per page.
4. The result opens in the editable preview; saving redirects to the new recipe.

Without a stored Gemini key the page says so up front (banner with a link to `/einstellungen`) and
**Rezept erkennen** stays disabled, so no photos are uploaded for a scan that cannot run.

The OCR prompt asks Gemini to rewrite the description and the method **in its own words** while
keeping every ingredient, amount, time and temperature. Printed cookbook pages are usually online
too, and a verbatim transcription trips Gemini's recitation (copyright) filter, which then returns
an empty answer — one page of an affected book is enough. If the filter still blocks a scan, the
backend answers with a curated message (`Urheberrechtsfilter`) that the scan page shows verbatim;
the pages stay in the list so the user can retry or scan them one at a time.

```
POST /api/ai/ocr
  { "imageIds": ["<uuid>", "<uuid>"] }   // 1–10, order = page order
  → 200 { "recipes": [ { … } ] }         // exactly one merged recipe
  → 422 { "error": "Der KI-Dienst hat die Texterkennung blockiert (Urheberrechtsfilter) …" }
```

### Importing a recipe from a link

`/rezepte/importieren` accepts a shared address and starts the import on its own.

- **Android** — the app manifest registers a `share_target`, so Rezeptmeister appears in the system
  share sheet. Chrome sends `url`, most other apps put "Title https://…" into `text`; both are handled.
- **iOS** — Apple does not support `share_target` for web apps. The next best thing is a shortcut;
  the full step-by-step guide is inside the app under **Mehr → iOS-Kurzbefehl einrichten**
  (source: `frontend/src/lib/pwa/ios-shortcut.ts`). In short: Kurzbefehle → new shortcut →
  *Im Teilen-Sheet zeigen* → action **URL öffnen** →
  `https://YOUR-HOST/rezepte/importieren?url=[Kurzbefehleingabe]`.
- Sharing while signed out works: the login redirect keeps the query string, so the address survives
  the sign-in and the import continues afterwards.

### Shopping list without a network

Ticking, adding and deleting work in airplane mode. Each change is applied locally, written to
IndexedDB and queued; a banner shows the number of unsent changes. When the connection returns the
queue is replayed against the server, temporary ids are swapped for real ones, and the banner clears.
The queue also survives a reload — see [Offline Mode](#offline-mode).

### Touch conventions

Every page is measured against these rules on iPhone (390 px), Pixel (412 px) and iPad (810 px):

- no horizontal overflow, and no content clipped by `overflow-x-hidden`
- tap targets ≥ 44 × 44 px (WCAG 2.5.5; inline links in running text excepted)
- form fields ≥ 16 px font size — below that iOS zooms in on focus
- modals become bottom sheets under `md`; sticky action bars sit above the home indicator
  (`safe-area-inset-bottom`)

The shared utilities (`min-tap`, `safe-area-inset-*`, `scrollbar-none`) live in
`frontend/src/app/globals.css`; the touch-only variants use `pointer-coarse:`.
`frontend/tests/mobile-navigation.spec.ts` enforces all four rules on every route.

Action rows use shared primitives from `frontend/src/components/ui/` rather than ad-hoc flex
containers, so nothing wraps into a ragged trailing button on a narrow screen:

| Primitive | Use |
| --------- | --- |
| `ActionGrid` / `ActionTile` | Equal-width tiles with an icon over a label — the dashboard quick actions |
| `ActionBar` | An action row whose children share the width evenly on phones and flow naturally from `sm` up |
| `LinkButton` | A link styled as a button. Use it instead of nesting `<Button>` inside `<Link>`, which produces a `<button>` inside an `<a>` — invalid HTML and ambiguous for screen readers and the keyboard |
| `buttonClasses()` | The class computation behind `Button`, exported so `LinkButton` stays pixel-identical |

---

## Architecture

```
┌──────────────────────────────────────────────────┐
│  Browser                                         │
│  Next.js App (PWA) · Service Worker · IndexedDB  │
└───────────────────────┬──────────────────────────┘
                        │ HTTPS
                        ▼
┌──────────────────────────────────────────────────┐
│  Next.js 16 (App Router)              :3001      │
│  ├─ NextAuth.js JWT sessions                     │
│  ├─ Drizzle ORM → PostgreSQL (CRUD)              │
│  ├─ Zod validation + Rate limiting               │
│  └─ AI proxy routes (decrypt key, forward)       │
└───────┬──────────────────────────┬───────────────┘
        │ SQL (drizzle/postgres)   │ HTTP (private)
        ▼                          ▼
┌──────────────────┐   ┌──────────────────────────┐
│  PostgreSQL 16   │   │  FastAPI backend  :8000   │
│  + pgvector      │   │  ├─ Gemini embeddings     │
│  ├─ HNSW index   │   │  ├─ OCR (multimodal)      │
│  └─ VECTOR(3072) │   │  ├─ Recipe suggestions    │
└──────────────────┘   │  ├─ Image generation      │
                        │  ├─ URL / web import      │
                        │  └─ Nutrition estimates   │
                        └──────────────────────────┘
```

**Key rule:** Next.js API routes decrypt the user's API key server-side and inject it into each FastAPI request. The key is never sent to the browser and never stored in FastAPI.

### Database Schema (11 Tabellen)

| Table | Purpose |
|-------|-------|
| `users` | Registration, roles (`admin`/`user`), status (`pending`/`approved`/`rejected`), encrypted API key column (`api_key_encrypted`) |
| `recipes` | Recipe metadata, source type, nutrition |
| `ingredients` | Recipe ingredients with amounts and Swiss units |
| `images` | Recipe photos, source type (`upload`/`ai_generated`/`web_import`), image embeddings |
| `recipe_notes` | User notes and star ratings on recipes |
| `recipe_cook_logs` | Cook history: one row per «gekocht am» (date, servings, note) |
| `shopping_list_items` | Shopping items, checked status, aisle categories |
| `meal_plans` | Weekly slots (breakfast/lunch/dinner/snack) |
| `collections` | User-created recipe collections / cookbooks |
| `collection_recipes` | Join table linking recipes to collections |
| `re_embed_jobs` | Admin re-embedding job progress (backend-only; not in the Drizzle schema) |

---

## Tech Stack

| Layer | Technology | Version |
|-------|------------|--------|
| **Frontend framework** | Next.js App Router (TypeScript) | 16.4.6 |
| **UI runtime** | React | 19.3.1 |
| **Styling** | Tailwind CSS | v4 |
| **Icons** | Lucide React | 1.82.0 |
| **ORM (frontend)** | Drizzle ORM + drizzle-kit | 0.45.4 / 0.31.11 |
| **Auth** | NextAuth.js v5 (JWT, Credential) | 5.0.0-beta.32 |
| **DB driver** | postgres (native) | 4.2.0 |
| **Drag-and-drop** | @dnd-kit | 6.3.1 |
| **PDF export** | @react-pdf/renderer | 4.9.2 |
| **Image processing** | sharp | 0.35.4 |
| **Offline storage** | idb (IndexedDB) | 8.0.4 |
| **Date utilities** | date-fns (Europe/Zurich) | 4.4.0 |
| **Backend framework** | FastAPI (async Python) | 0.165+ |
| **Python runtime** | uv | latest |
| **ORM (backend)** | SQLAlchemy 2.1 + Alembic (asyncpg) | 2.1.9+ / 1.20.1+ |
| **Database** | PostgreSQL 16 + pgvector | pg16 |
| **AI models** | Google Gemini (Embedding 2, Flash, Pro) | latest |
| **E2E tests** | Playwright | 1.65.1 |
| **Unit tests** | Vitest (frontend), Pytest (backend) | 5.1.2 / 9.0.3+ |

---

## Local Development

### Running Everything

```bash
# Start PostgreSQL + FastAPI (Docker)
docker compose up -d

# Frontend dev server (hot reload)
cd frontend && npm run dev     # http://localhost:3001

# (Optional) Run FastAPI outside Docker for active backend development
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8100
# Note: set DATABASE_URL to localhost:5434 (host-mapped port)
```

### Key Commands

**Frontend**
```bash
cd frontend
npm run dev                   # Dev server on http://localhost:3001
npm run build                 # Production build (must pass before any merge)
npm run lint                  # ESLint
npm run test                  # Unit tests (Vitest)
npm run test:watch            # Vitest watch mode
npx drizzle-kit generate      # Generate migration from schema changes
npx drizzle-kit migrate       # Apply pending migrations
npx drizzle-kit studio        # Visual DB browser
npx playwright install        # First run: Chromium + WebKit browsers
npx playwright test           # E2E tests, all four projects (port 3002)
npx playwright test --project=chromium   # Only the desktop phase specs
npx playwright test --ui      # Interactive Playwright UI
npx playwright show-report    # View last test report
```

**Backend**
```bash
cd backend
uv sync                                              # Install dependencies
uv run uvicorn app.main:app --reload --port 8100    # Dev server
uv run pytest                                        # All tests
uv run pytest tests/test_embedding_service.py       # Single file
uv run pytest -k "test_ocr"                         # By name
uv run ruff check .                                  # Lint (rules in pyproject.toml, same as CI)
uv run alembic upgrade head                         # Apply migrations
uv run alembic check                                # Models vs. DB schema (same as CI)
uv run alembic revision --autogenerate -m "desc"    # Generate migration
```

**Docker**
```bash
docker compose up -d           # Start all services
docker compose logs backend    # FastAPI logs
docker compose logs db         # PostgreSQL logs
docker compose down            # Stop services
docker compose down -v         # Stop + remove volumes (wipes DB)
```

### Database Inspection

```bash
# Visual browser (Drizzle Studio)
cd frontend && npx drizzle-kit studio

# Direct psql (host port 5434 → container 5432)
psql postgresql://rezeptmeister:localdev@localhost:5434/rezeptmeister

# Via Docker exec
docker compose exec db psql -U rezeptmeister -d rezeptmeister
# Useful psql commands: \dt (tables), \d recipes (schema), SELECT * FROM users;

```

---

## Environment Variables

### Why three separate files?

There are three `.env` locations, each for a different runtime. Merging them into one root file would not work cleanly — the three runtimes have different loading mechanisms, different path roots, and even different `DATABASE_URL` formats for the same database.

| File | Read by | Why it lives here |
|------|---------|------------------|
| `frontend/.env.local` | Next.js (Node.js process) | Next.js's native convention. `.env.local` is auto-excluded from git by Next.js's default `.gitignore` — a security feature you get for free. |
| `backend/.env` | FastAPI (`pydantic-settings`) | Only relevant when running FastAPI locally outside Docker. In Docker, `docker-compose.yml` injects these values directly via `environment:` — this file is not mounted into the container. |
| `.env` (project root) | `docker-compose.yml` + test suites | Docker Compose reads it for `DB_PASSWORD` and `INTERNAL_SECRET`. Playwright and Pytest tests read it for `GEMINI_TEST_KEY` and admin credentials. Not read by Next.js or FastAPI at runtime. |

> **Production:** None of these files travel to production. Secrets are set on the deployment platforms (Vercel, Render) from 1Password via `scripts/sync-prod-env.sh`. See [Secrets in 1Password](#secrets-in-1password-single-source-of-truth) and [Production Deployment](#production-deployment).

---

### `frontend/.env.local`

> Copy from `.env.example` and fill in the three generated secrets before first run.

| Variable | Description | How to generate / Example |
|----------|-------------|---------------------------|
| `DATABASE_URL` | PostgreSQL connection string for Drizzle ORM (postgres.js driver) | `postgresql://rezeptmeister:localdev@localhost:5434/rezeptmeister` — note port **5434** (host-mapped from Docker's 5432) |
| `NEXTAUTH_SECRET` | Signs and verifies JWT session tokens | `openssl rand -base64 48` |
| `NEXTAUTH_URL` | Canonical app URL — must match the browser origin exactly. **Local only:** deliberately not set on Vercel, where Auth.js derives the host per request; a fixed value would break login on Preview URLs | `http://localhost:3001` |
| `BACKEND_URL` | Internal URL for Next.js → FastAPI proxy calls (server-side only, never reaches the browser) | `http://localhost:8100` |
| `UPLOAD_DIR` | Where uploaded images are stored, relative to `frontend/` | `./uploads` |
| `ENCRYPTION_KEY` | AES-256-GCM key used to encrypt user API keys at rest. **Must be exactly 64 hex characters (32 bytes).** | `openssl rand -hex 32` |
| `INTERNAL_SECRET` | Shared secret that Next.js sends to FastAPI on every AI request, so FastAPI can reject unauthenticated calls. Must match `backend/.env`. | `openssl rand -hex 32` |
| `CRON_SECRET` | Bearer secret for the Vercel cron `/api/cron/keepalive` (`frontend/vercel.json`, every 10 min). The route rejects all calls when unset. | `openssl rand -hex 32` |
| `UPSTASH_REDIS_REST_URL` | *(Optional)* Upstash Redis REST URL for distributed rate limiting. Omit locally to use the in-memory limiter. | Upstash console, or the Vercel integration |
| `UPSTASH_REDIS_REST_TOKEN` | *(Optional)* Upstash Redis REST token, paired with the URL above. | Upstash console, or the Vercel integration |
| `GITHUB_ISSUES_TOKEN` | *(Optional)* Creates and lists the issues behind `/wuensche`. Issues appear under the token owner's account. Playwright blanks it so that no test run creates a real issue. | GitHub → Settings → Developer settings → Fine-grained tokens: *Only select repositories* → this repo, permission *Issues: Read and write*, nothing else |
| `GEMINI_TEST_KEY` | *(Optional)* Gemini API key used only during live E2E tests. Never used in the running app. | Gemini API key from Google AI Studio |
| `TEST_ADMIN_EMAIL` | *(Optional)* Admin email injected into Playwright tests | `test-admin@example.com` |
| `TEST_ADMIN_PASSWORD` | *(Optional)* Admin password injected into Playwright tests | A strong test password — never a real production credential |

---

### `backend/.env`

Used when running FastAPI locally outside Docker (`uv run uvicorn ...`). When FastAPI runs inside Docker, `docker-compose.yml` provides these variables directly and this file is ignored.

| Variable | Description | Local value | Docker value (set in compose) |
|----------|-------------|-------------|-------------------------------|
| `DATABASE_URL` | asyncpg connection string — note the `+asyncpg` driver prefix required by SQLAlchemy 2 async | `postgresql+asyncpg://rezeptmeister:localdev@localhost:5434/rezeptmeister` | `postgresql+asyncpg://rezeptmeister:localdev@db:5432/rezeptmeister` (uses Docker service name `db`) |
| `UPLOAD_DIR` | Image storage path from FastAPI's working directory | `../uploads` (one level up from `backend/`) | `/app/uploads` (inside the container) |
| `INTERNAL_SECRET` | Must match the value in `frontend/.env.local` exactly | *(same as frontend)* | *(injected by docker-compose)* |
| `DEBUG` | Enables `/docs`, `/redoc`, `/openapi.json` on the FastAPI server | `true` | `false` |
| `GEMINI_EMBEDDING_MODEL` | Which Gemini model to use for embeddings | `gemini-embedding-2-preview` | *(same)* |
| `GEMINI_OCR_MODEL` | Which Gemini model to use for OCR | `gemini-3.1-pro-preview` | *(same)* |

---

### `.env` (project root)

Read by **three consumers** — docker-compose, Playwright tests, and Pytest tests. Not read by Next.js or FastAPI at runtime.

| Variable | Consumer | Purpose |
|----------|----------|---------|
| `DB_PASSWORD` | `docker-compose.yml` | Interpolated into `POSTGRES_PASSWORD` (db service) and `DATABASE_URL` (backend service) |
| `INTERNAL_SECRET` | `docker-compose.yml` | Injected into the FastAPI container; must match `frontend/.env.local` |
| `GEMINI_TEST_KEY` | Playwright (`phase-6/7/8.spec.ts`) + Pytest (`test_live_gemini.py`) | Real Gemini API key for live AI tests; tests skip automatically when not set |
| `TEST_ADMIN_EMAIL` | Playwright (all phases with admin flows) | Admin login credentials for E2E tests |
| `TEST_ADMIN_PASSWORD` | Playwright (all phases with admin flows) | Admin login credentials for E2E tests |

Both test suites resolve this file via `../../.env` relative to their `tests/` directory — making the project root the single shared location both can reach.

---

### Why `DATABASE_URL` appears in both runtimes with different formats

Both Next.js and FastAPI connect to the same PostgreSQL instance, but use different drivers that require different URL prefixes:

| Runtime | Driver | URL format |
|---------|--------|------------|
| Next.js (Drizzle) | `postgres` (postgres.js) | `postgresql://user:pass@host:port/db` |
| FastAPI (SQLAlchemy async) | `asyncpg` | `postgresql+asyncpg://user:pass@host:port/db` |

The host also differs: `localhost:5434` from the host machine vs. `db:5432` from inside the Docker network.

---

### Secrets in 1Password (single source of truth)

All secrets live in [1Password Environments](https://www.1password.dev/environments/). The `.env` files above are not edited by hand: in development they are mounted from 1Password, in production the values are pushed to Vercel and Render by a script. To change a variable, change it in 1Password — never in a `.env` file or in the Vercel/Render dashboard.

| 1Password Environment | Target | How it gets there |
|-----------------------|--------|-------------------|
| `Rezeptmeister Dev` | `frontend/.env.local` and `.env` (project root) | Mounted file |
| `Rezeptmeister Dev Backend` | `backend/.env` | Mounted file |
| `Rezeptmeister Prod` | Vercel (Production) | `scripts/sync-prod-env.sh vercel` |
| `Rezeptmeister Prod Backend` | Render service `rezeptmeister-api` | `scripts/sync-prod-env.sh render` |
| `Rezeptmeister Preview` | Vercel Preview (own Neon database) | `scripts/sync-prod-env.sh preview` |

Dev is split in two because `DATABASE_URL` (driver prefix) and `UPLOAD_DIR` differ between the frontend and the backend file. `INTERNAL_SECRET` therefore exists in both Dev environments and in both Prod environments; the values must be identical (the sync script refuses to run if the two Prod values differ).

#### Development: mounted `.env` files

A mounted `.env` path is a live named pipe (FIFO), not a regular file. 1Password feeds it on demand, so:

- The 1Password desktop app must be unlocked for `npm run dev`, `docker compose` and the test suites to see their variables.
- Do not `cat`, copy or commit these paths, and do not point editors or tools at them. Edit values in the 1Password app, then restart the dev servers.
- `GEMINI_TEST_KEY`, `TEST_ADMIN_EMAIL` and `TEST_ADMIN_PASSWORD` exist only in the Dev environment.
- The mounts are set up once per machine: in the 1Password app (Developer → Environments) enable the local `.env` mount for each Environment and choose the target path from the table above. Delete any existing plain `.env` file at that path first. See the [local `.env` file docs](https://www.1password.dev/environments/local-env-file/).

**Host port of the backend:** the FastAPI container is published on host port **8100** (`docker-compose.override.yml`, gitignored, local only), because port 8000 is occupied by an always-on local service. Inside the container FastAPI still listens on 8000, and `BACKEND_URL=http://backend:8000` between containers and the Render deployment are unchanged. `BACKEND_URL` in `Rezeptmeister Dev` must therefore be `http://localhost:8100`.

#### Production: sync script

```bash
scripts/sync-prod-env.sh                      # dry run for Vercel and Render, writes nothing
scripts/sync-prod-env.sh vercel               # dry run, one target
scripts/sync-prod-env.sh render --apply       # write differences
scripts/sync-prod-env.sh vercel --apply --write-sensitive   # also write sensitive variables
```

Prerequisites: the 1Password CLI (`brew install 1password-cli`) with *Integrate with 1Password CLI* enabled (1Password → Settings → Developer), a logged-in `vercel` CLI, and a Render API key stored as `RENDER_API_KEY` in `Rezeptmeister Prod Backend`.

What it does and does not do:

- Values reach the script only as environment variables of an `op run --environment …` subprocess. It prints variable names with a status (`gleich`, `neu`, `geaendert`, …) and never values.
- Only variables on a fixed allowlist per target are written. `RENDER_API_KEY` stays in 1Password. The `UPSTASH_REDIS_*` variables are managed by the Vercel/Upstash integration and are deliberately not part of 1Password.
- The `vercel` target writes the **Production** target only. Preview has its own target, see below.
- **Sensitive Vercel variables cannot be read back** (`vercel env pull` returns an identical placeholder for all of them). `ENCRYPTION_KEY`, `NEXTAUTH_SECRET`, `CRON_SECRET`, `INTERNAL_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` and `GITHUB_ISSUES_TOKEN` are therefore shown as `nicht lesbar` and written only with `--write-sensitive`, again as sensitive. **Never seed 1Password from `vercel env pull`**: it would store the placeholder instead of the real secret.
- `ENCRYPTION_KEY` is written only with `--allow-encryption-key`. Changing it makes every stored user API key undecryptable; users must re-enter their Gemini key, and the old `api_key_encrypted` values should be cleared so the app reports "no key stored" instead of a decryption error.
- The script aborts if `DEBUG` is true while `ENVIRONMENT=production` (the backend would refuse to start).
- It does not deploy. After a sync, redeploy Vercel (`vercel redeploy <production-url>`) and trigger a Render deploy, otherwise the running services keep their old values.

The guards and write rules are covered by unit tests that need neither 1Password, Vercel nor Render (everything external is mocked):

```bash
python3 -m unittest discover -s scripts -p "test_*.py" -v
```

#### Preview deployments (isolated from production)

Preview deployments must never touch production data. They run with their own Neon database (`rezeptmeister-preview`, Frankfurt, scale-to-zero) and their own secrets from `Rezeptmeister Preview`:

| Variable | Preview |
|----------|---------|
| `DATABASE_URL` | Neon pooled endpoint (the app uses `prepare: false`, so the pooler is fine) |
| `NEXTAUTH_SECRET`, `ENCRYPTION_KEY`, `INTERNAL_SECRET` | own values, different from production (the script aborts if `INTERNAL_SECRET` equals production) |
| `BACKEND_URL`, `SUPABASE_SERVICE_ROLE_KEY` | **not set** — AI features answer 503 and image upload does not work in Preview |
| `GITHUB_ISSUES_TOKEN` | **not set** — `/wuensche` answers 503, so Preview cannot create public issues |
| `SUPABASE_URL` | still set, because `env-check.ts` requires it when `NODE_ENV=production`; harmless without the service-role key |

`scripts/sync-prod-env.sh preview --apply --write-sensitive` writes the four variables (all sensitive). The script refuses a `DATABASE_URL` that points to Supabase. `PREVIEW_ADMIN_EMAIL` and `PREVIEW_ADMIN_PASSWORD` in the same Environment are only used to create the one admin user of the Preview database; Preview has no seed users.

Create a Preview deployment without pushing to GitHub (the Vercel project root is `frontend/`, so run it from the repository root):

```bash
VERCEL_ORG_ID=team_GTRnjCA1AqYMFTeMF4SKpygy VERCEL_PROJECT_ID=prj_2FLFo6ujE4EejrnlGoETGtbKd42p vercel deploy
```

**Setting up or rebuilding the Preview database:** dump the schema of the local database (`pg_dump --schema-only --no-owner --no-privileges`) and apply it over the **direct** (non-pooled) Neon endpoint. The dump header runs `set_config('search_path', '', false)`; over the pooled endpoint that session setting leaks into other pooled connections and later queries fail with `relation "users" does not exist`. If that happens, restart the Neon compute endpoint.

---

## Advanced Features

### BYOK API Key Security

Users provide their own Gemini API key. The app handles the full lifecycle:

1. User enters key at `/einstellungen`
2. Next.js API route encrypts it with `ENCRYPTION_KEY` (AES-256-GCM)
3. Encrypted value stored in `users.api_key_encrypted` column
4. On each AI request: Next.js decrypts + injects the key into the FastAPI request header
5. FastAPI uses the key, then discards it — never writes it to disk or logs

Frontend shows only the last 4 characters (`sk-...abc1`). The plaintext key never reaches the browser after initial entry.

### Rate Limiting

Two layers, both configured in `frontend/src/lib/rate-limit.ts`:

- **Distributed (Redis-backed)** limiting on every API route via [Upstash](https://upstash.com) (`@upstash/ratelimit`, sliding window) — **100 requests / 15 min per IP** by default, stricter on `/api/auth/*` (**10 / 15 min**, brute-force protection) `/api/ai/*` (Gemini quota protection) and `POST /api/wuensche` (**5 / 15 min**, each call creates a public issue). On Vercel's serverless platform an in-memory store would be per-instance and bypassable by spreading requests across cold-start containers; the Redis limiter enforces the limit **across all instances**.
- **In-memory fixed window** as the fallback when Upstash is not configured — outside production only (local development, CI); in production missing Upstash credentials throw (fail closed). Same limits; sufficient for single-instance / self-hosted deployments.
- A blocked request gets `429` with `Retry-After` set to the seconds until the window frees up again (computed per request). Successful responses carry no rate-limit headers.

> **Production requires Upstash credentials** (see [Environment Variables (Production)](#environment-variables-production)). Without them, rate limiting silently degrades to the per-instance in-memory limiter on serverless. The limiter reads `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`, falling back to the `UPSTASH_REDIS_KV_REST_API_URL` / `UPSTASH_REDIS_KV_REST_API_TOKEN` names that the Vercel Upstash Marketplace integration provisions.

### Semantic Search Pipeline

```
User query
    │ Gemini Embedding 2 (prefix: "search_query: ")
    ▼
3072-dim vector
    │ pgvector cosine distance (<=>)
    ▼
Vector search results ─┐
                        ├─ Reciprocal Rank Fusion ──▶ Hybrid results
Full-text (tsvector) ──┘
```

HNSW index on `recipes.embedding` for production-scale vector search.

### Offline Mode

- Service Worker intercepts fetch events (CacheFirst for assets, NetworkFirst for navigations).
  API routes are deliberately **network-only** — they carry auth-scoped data and are never cached.
- "Offline verfügbar" toggle on recipe detail → stores JSON + thumbnail in IndexedDB
- `/offline` and `/offline/rezept` pages work fully without a network connection
- **Shopping list write queue** (`frontend/src/lib/offline/shopping-sync.ts`): every tick, addition
  and deletion is applied optimistically, persisted to IndexedDB and queued as a pending op.
  Consecutive ops on the same item are collapsed, offline-created items get a temporary id that is
  swapped for the server id after the flush, and permanent server rejections (4xx) drop the op
  instead of retrying forever.
- Sync resumes automatically on `online`, on tab focus and on page load

### Admin Re-Embedding

When upgrading to a new embedding model:

1. Admin Dashboard → "Re-Embed All Recipes"
2. FastAPI re-processes recipes sequentially (rate-limit safe)
3. The same job then embeds every image that has no embedding yet (existing image embeddings are left untouched); images count towards the progress total and appear in the job details as `Bild: <file name>`
4. Progress visible in admin UI in real time
5. Endpoint chain: `POST /api/admin/re-embed` → `POST /admin/re-embed-user` (FastAPI)

### Swiss Units & Auto-Conversion

All units use Swiss standard. On import from US recipes:

| US | Swiss |
|----|-------|
| 1 cup flour | 125 g |
| 1 cup sugar | 200 g |
| 1 cup liquid | 2.37 dl |
| °F | °C |
| oz | g |
| lb | kg |

Conversion utilities: `frontend/src/lib/units/converter.ts`

---

## Testing

Rezeptmeister uses a **three-layer testing strategy**. A feature is not done until all applicable layers pass.

### Layer 1 — Unit Tests (Vitest)

Pure functions, React hooks, utilities.

```bash
cd frontend && npm run test
```

Examples: unit converter, cryptography helpers, timer parser, aisle categorizer, debounce hook,
search-query builder (`search-query.test.ts`), Swiss seasonal calendar (`saison.test.ts`).

`src/lib/recipes/__tests__/search.integration.test.ts` is the exception to "pure functions": it runs
the real search query against the real PostgreSQL instance, because `to_tsquery`, `word_similarity`
and the `rm_normalize()` function are exactly what needs proving. It skips itself when no database
is reachable.

### Layer 2 — Integration Tests (Pytest)

API endpoints against a real PostgreSQL instance (never SQLite).

```bash
cd backend && uv run pytest
```

Tests skip gracefully when the DB is unavailable (`pytest.mark.skipif` on connection check). Key files: `tests/test_embedding_service.py`, `tests/test_ocr_service.py`, `tests/test_suggest_routes.py` (suggestion prompt, quality gate and retry path).

### Layer 3 — E2E Tests (Playwright)

Full user journeys across all 22 phases, plus a device suite for the mobile experience (Phase 19).

```bash
cd frontend
npx playwright install                        # First run: downloads Chromium + WebKit
npx playwright test                           # Everything, all four projects
npx playwright test --project=chromium        # Only the phase specs (desktop)
npx playwright test --project=mobile-safari   # Only the mobile suite on iPhone 14
npx playwright test tests/phase-8.spec.ts     # Single phase
npx playwright test --ui                      # Interactive mode
npx playwright show-report                    # HTML report
```

> Tests run on port **3002** (separate from the dev server on 3001). Playwright config: `frontend/playwright.config.ts`.

#### Projects

| Project | Device | Runs |
| ------- | ------ | ---- |
| `chromium` | Desktop Chrome | `tests/phase-*.spec.ts` — the phase specs |
| `mobile-safari` | iPhone 14 (WebKit) | `tests/mobile-*.spec.ts` |
| `mobile-chrome` | Pixel 7 (Chromium) | `tests/mobile-*.spec.ts` |
| `tablet` | iPad gen 7 (WebKit) | `tests/mobile-*.spec.ts` |

The split runs on the filename, so the phase specs never execute on viewports they were not written
for. The three device projects share one login (`tests/mobile-auth.setup.ts` → `.auth/mobile.json`)
and block the Service Worker: without that, WebKit routes `fetch` calls past `page.route` and the
suite would fire real Gemini requests instead of checking the call contract. Service Worker
registration, caching and the offline fallback are covered by `phase-17` in the `chromium` project.

### Test Files

| File | Covers |
| ---- | ------ |
| `tests/phase-{1..18}.spec.ts` | One implementation phase each — all 18 implemented and passing |
| `tests/phase-1b-drizzle-auth.spec.ts` | Phase 1.2: NextAuth endpoints, route protection, `/api/health`, Drizzle schema consistency |
| `tests/phase-20.spec.ts` | Dashboard home button on phones, prefix/ingredient search, equal-width action tiles, suggestion cards with reasoning and ingredient chips |
| `tests/phase-20-update.spec.ts` | "New app version" notice: running Service Worker, changed `sw.js`, update check, takeover |
| `tests/phase-21.spec.ts` | URL-import save bugfix, cook history, ingredients per step, backup/restore, substitution assistant, AI week planner (bulk endpoint, stubbed dialog flow, live Gemini test) |
| `tests/phase-22.spec.ts` | Wishes: form, status list, send and load errors (API stubbed, never creates an issue) |
| `tests/mobile-navigation.spec.ts` | Every area reachable by tapping (tab bar → *Mehr*, sidebar on tablet); per-page overflow, tap-target and font-size audit |
| `tests/mobile-erfassen.spec.ts` | `[+]` sheet → all three capture routes; two photos → **one** OCR call with two `imageIds` |
| `tests/mobile-import.spec.ts` | Share target (`?url=`, `?text=`), manifest wiring, address surviving the login redirect |
| `tests/mobile-einkaufsliste.spec.ts` | Tick and add offline, queue replay, server state after reconnect |
| `tests/mobile-install.spec.ts` | Way back to the home screen after the installed icon disappeared |

Credentials come from `TEST_ADMIN_EMAIL` / `TEST_ADMIN_PASSWORD` in the root `.env`; without them the
mobile suite skips instead of failing.

### Continuous Integration (GitHub Actions)

`.github/workflows/ci.yml` runs on **every push**, on `main` and on every other branch, Dependabot's PR branches included (their result shows up in the PR). It can also be started by hand under *Actions → CI → Run workflow*. Three jobs run in parallel, each with its own throwaway `pgvector/pgvector:pg16` database built from `db/init.sql`:

| Job | Runs | Notes |
|-----|------|-------|
| **Frontend** | `npm ci`, `npm run lint`, `npx vitest run`, `npm run build` | Node 24, as on Vercel. The `*.integration.test.ts` files run against the DB and are not skipped. |
| **Backend** | `uv sync --locked --extra dev`, `alembic stamp head` + `alembic check`, `ruff check`, `pytest` with deprecation warnings as errors | Python 3.12, as in the image. `--locked` fails when `pyproject.toml` and `uv.lock` disagree. `alembic check` fails when the SQLAlchemy models (including their indexes) differ from `db/init.sql`. |
| **E2E** | FastAPI on port 8100 plus `npx playwright test --project=chromium` | Also loads `db/seed.sql` and signs in with the seed account `admin@rezeptmeister.ch`. `NEXTAUTH_SECRET`, `INTERNAL_SECRET` and `ENCRYPTION_KEY` are generated fresh on every run. On failure, the Playwright report and the backend log are uploaded as artifacts. |

Not in CI, on purpose:

- **Live Gemini tests**: no `GEMINI_TEST_KEY` is stored, so they skip automatically.
- **Mobile projects** (WebKit): run them locally with `npx playwright test`.

A green run is not a deploy gate. Vercel and Render deploy on every push to `main`, whatever CI reports. Wait for green before you merge.

---

## Production Deployment

Rezeptmeister is deployed on three free-tier services. Every push to `main` auto-deploys to both Vercel and Render.

### Live URLs

| Service | URL | Purpose |
|---------|-----|---------|
| **Frontend** | [rezeptmeister.vercel.app](https://rezeptmeister.vercel.app) | Next.js app (Vercel, free) |
| **Backend** | [rezeptmeister-api.onrender.com](https://rezeptmeister-api.onrender.com) | FastAPI AI pipeline (Render, free, Frankfurt) |
| **Database** | Supabase (eu-west-1) | PostgreSQL 17 + pgvector 0.8 |
| **Image Storage** | Supabase Storage | `recipe-images` bucket (1 GB free) |

### Architecture (Production)

```
┌──────────────────┐     ┌───────────────────────┐     ┌──────────────────────┐
│ Vercel (Free)    │     │ Render (Free, FFM)    │     │ Supabase (Free, EU)  │
│                  │     │                       │     │                      │
│ Next.js Frontend │────▶│ FastAPI Backend        │────▶│ PostgreSQL 17        │
│ + NextAuth       │     │ AI pipeline, OCR,     │     │ + pgvector 0.8       │
│ + Drizzle ORM ───│─────│─ embeddings, search   │────▶│ + Storage (images)   │
│ + API Routes     │     │                       │     │                      │
└──────────────────┘     └───────────────────────┘     └──────────────────────┘
```

### Image Storage: Supabase Storage

Production uses **Supabase Storage** instead of local filesystem. Both Vercel and Render have ephemeral filesystems — uploaded files would be lost on redeploy.

| Operation | How it works |
|-----------|-------------|
| **Upload** (frontend) | Next.js API route → `@supabase/supabase-js` → Supabase Storage bucket |
| **Serving** | `/api/uploads/*` → 302 redirect to Supabase CDN signed URL |
| **AI image generation** (backend) | FastAPI → Gemini API → upload bytes to Supabase Storage REST API |
| **OCR / Embedding** (backend) | Downloads image from Supabase authenticated URL → temp file → process → cleanup |
| **Delete** | Removes from both DB and Supabase Storage |

In local development, the backend falls back to local filesystem (`uploads/`) when `SUPABASE_URL` is not set.

### Free Tier Limitations

| Platform | Limitation | Impact |
|----------|-----------|--------|
| **Render** | Free services sleep after 15 min inactivity | First AI request after sleep = ~30-60s cold start |
| **Supabase** | DB pauses after 1 week of zero activity | Auto-resumes on first request (~5s delay) |
| **Vercel** | Serverless function timeout = 10s (free) | Fine — heavy AI work goes through FastAPI |

### Environment Variables (Production)

**Vercel Dashboard** (`frontend`):

| Variable | Value |
|----------|-------|
| `DATABASE_URL` | `postgresql://postgres.<ref>:<password>@aws-1-eu-west-1.pooler.supabase.com:6543/postgres` |
| `NEXTAUTH_SECRET` | Generated with `openssl rand -base64 48` |
| `BACKEND_URL` | `https://rezeptmeister-api.onrender.com` |
| `ENCRYPTION_KEY` | Generated with `openssl rand -hex 32` |
| `INTERNAL_SECRET` | Generated with `openssl rand -hex 32` (must match Render) |
| `CRON_SECRET` | Generated with `openssl rand -hex 32` — required by the Vercel cron `/api/cron/keepalive` |
| `GITHUB_ISSUES_TOKEN` | Fine-grained GitHub token for `/wuensche`, see [`frontend/.env.local`](#frontendenvlocal) |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | From Supabase Dashboard → Settings → API |
| `UPSTASH_REDIS_KV_REST_API_URL` | Auto-provisioned by the Vercel **Upstash for Redis** Marketplace integration — REST endpoint for distributed rate limiting |
| `UPSTASH_REDIS_KV_REST_API_TOKEN` | Auto-provisioned by the same integration — REST token (paired with the URL above) |

> **Upstash for Redis** is added via the project's Storage tab (Marketplace → Upstash → Pay-As-You-Go, Frankfurt). The integration injects the `UPSTASH_REDIS_*` variables automatically for Production + Preview — you do not set them by hand. Required for the distributed rate limiter (see [Rate Limiting](#rate-limiting)).

**Render Dashboard** (`backend`):

| Variable | Value |
|----------|-------|
| `DATABASE_URL` | `postgresql+asyncpg://postgres.<ref>:<password>@aws-1-eu-west-1.pooler.supabase.com:6543/postgres` |
| `INTERNAL_SECRET` | Same value as Vercel |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Same value as Vercel |
| `UPLOAD_DIR` | `/tmp/uploads` |
| `CORS_ORIGINS_RAW` | `https://rezeptmeister.vercel.app` |
| `DEBUG` | `false` |

> **Note:** The `DATABASE_URL` format differs between frontend (`postgresql://`) and backend (`postgresql+asyncpg://`). Both use the Supabase **connection pooler** (port 6543), which requires `statement_cache_size=0` for asyncpg (already configured in `database.py`) and `prepare: false` plus `max_pipeline: 1` for postgres.js (already configured in `frontend/src/lib/db/index.ts`). Without `prepare: false`, a failed prepared `COMMIT` is silently retried as `ROLLBACK` and the API reports success for rows that were never written. Without `max_pipeline: 1`, postgres.js 4 sends further queries on a busy connection once the pool is full, and Supavisor before 2.10 never answers them: pages hang until Vercel's 300 s timeout. `query_timeout: 15` makes a query fail instead of hanging if a connection goes silent.

### Database Migrations in Production

> **Do not run `drizzle-kit migrate` against the Supabase database.** Production has no
> `drizzle.__drizzle_migrations` table — the schema was created from `db/init.sql`, and the
> instance is shared with another project. `drizzle-kit migrate` would start at `0000` and try to
> create tables that already exist. The `drizzle/` folder is the migration path for **local**
> development only.

Apply new DDL to production by running the statements of the relevant migration file directly —
in the Supabase Dashboard → SQL Editor, or with `psql` against the direct (non-pooler) connection
string. Every migration in this repo is written to be idempotent (`IF NOT EXISTS`,
`CREATE OR REPLACE`), so re-running one is safe.

> **Do not use the Supabase MCP `apply_migration` tool either** (use `execute_sql` instead), and do
> not run `supabase db push`. Both write a row into `supabase_migrations.schema_migrations`, and
> that table belongs to the other project on this instance
> ([RAG-System](https://github.com/hwitzthum/RAG-System)) — it compares the table against its own
> `supabase/migrations/` folder on every deploy and aborts on any version it has no file for. On
> 2026-08-30 `0005_recipe_cook_logs.sql` was applied with `apply_migration`; the row
> `20260830103343 recipe_cook_logs` blocked RAG-System's migration deploys and failed its daily
> credential check until the row was removed with
> `supabase migration repair --status reverted 20260830103343` (run from RAG-System, which holds
> the credentials). The `recipe_cook_logs` table itself is unaffected by that repair — only the
> history row goes away, which is correct, because production DDL here is not tracked by any
> migration tool.

**Production matches `db/init.sql`** (verified 2026-11-30 against the catalog: indexes, columns,
constraints). A schema change therefore goes into four places: `frontend/src/lib/db/schema.ts`, a
new idempotent file in `frontend/drizzle/` (local DBs), `db/init.sql` (production, CI, fresh
setups) and the SQLAlchemy models in `backend/app/models/`, **including indexes** — otherwise
`alembic revision --autogenerate` proposes to drop them, and Render would apply that migration on
deploy. CI's `alembic check` fails when models and `db/init.sql` disagree. It compares index
columns and expressions, but not operator classes or `WITH` parameters.

**Shopping list: one row per ingredient and source.** `idx_shopping_list_unique_item` allows one
row per user, normalised ingredient name and unit, and source — your own entries
(`meal_plan_entry_id` NULL) or one meal-plan entry; the list adds them up
(`frontend/src/lib/shopping/consolidate.ts`). `meal_plan_entry_id` is `ON DELETE CASCADE`. Every
write path takes a per-user advisory lock (`lockShoppingList` in
`frontend/src/lib/shopping/list-write.ts`) and merges in code, so it works with and without the
index; the index is the structural guard. `0007_shopping_list_sources.sql` replaces the older
`idx_shopping_list_unique_ingredient` from `0003`, which never reached production: it allowed only
one row per ingredient and made «Einkaufsliste aus Wochenplan» fail as soon as two recipes shared
an ingredient. In production the statements of `0007` are applied after the code is deployed, in
this order: FK to `CASCADE`, check for duplicates by the new key, then
`CREATE UNIQUE INDEX CONCURRENTLY`. `0006_align_with_production.sql` only aligns local Drizzle
databases; production already has that state.

**`0008_enable_row_level_security.sql` is applied to production by hand**, like every migration
here. It enables row-level security on all tables of this app. No policies are needed: the app
connects as the table owner. Paste the file into the SQL editor, then verify (no table of this app
may be listed):

```sql
SELECT relname FROM pg_class
 WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity;
```

**`0004_smart_search.sql` is required for search to work at all.** Without `pg_trgm`, the
`rm_normalize()` function and the two trigram indexes, every query with a search term fails on the
`word_similarity()` call. Paste `frontend/drizzle/0004_smart_search.sql` into the SQL editor, then
verify:

```sql
SELECT extname FROM pg_extension WHERE extname = 'pg_trgm';       -- 1 Zeile
SELECT proname  FROM pg_proc     WHERE proname = 'rm_normalize';  -- 1 Zeile
SELECT indexname FROM pg_indexes
 WHERE indexname IN ('idx_recipes_title_norm_trgm', 'idx_ingredients_name_norm_trgm');
```

### Deploying Changes

Every push to `main` triggers automatic deployments on both platforms:

1. **Vercel** detects the push, builds the Next.js frontend (~2 min)
2. **Render** detects the push, builds the Docker image, runs Alembic migrations, starts uvicorn (~3-4 min)

No manual steps needed. To verify:
- Vercel: check [vercel.com/rautaki/rezeptmeister](https://vercel.com/rautaki/rezeptmeister) for deployment status
- Render: check [dashboard.render.com](https://dashboard.render.com) for `rezeptmeister-api` status

### Security Checklist

- [x] HTTPS enforced (Vercel auto-provisions SSL)
- [x] `ENCRYPTION_KEY` is exactly 64 hex chars (32 bytes)
- [x] `NEXTAUTH_SECRET` unique to production
- [x] No secrets committed to git (`.env.local` in `.gitignore`)
- [x] CORS in FastAPI restricted to the Vercel origin only
- [x] `INTERNAL_SECRET` shared between frontend and backend
- [x] API keys encrypted at rest (AES-256)
- [x] Rate limiting on all API endpoints
- [x] Distributed (Upstash Redis) rate limiting on all API routes — survives Vercel serverless cold starts
- [ ] Daily automated database backups (Supabase free tier: weekly point-in-time)

---

## Development → Production Workflow

### How Local Dev and Production Coexist

The same codebase runs in both environments. The only difference is environment variables and storage backend:

| Aspect | Local Development | Production |
|--------|-------------------|------------|
| **Frontend** | `npm run dev` on port 3001 | Vercel serverless |
| **Backend** | Docker or `uv run uvicorn` on host port 8100 | Render Docker container |
| **Database** | Local Docker PostgreSQL on port 5434 | Supabase pooler on port 6543 |
| **Image storage** | Local `uploads/` directory | Supabase Storage bucket |
| **Image serving** | Next.js reads from filesystem | 302 redirect to Supabase CDN |
| **Backend image access** | Reads from local disk | Downloads from Supabase authenticated URL |

### Developing a New Feature

```bash
# 1. Start local services
docker compose up -d          # PostgreSQL + pgvector + FastAPI
cd frontend && npm run dev    # Next.js on http://localhost:3001

# 2. Make your changes (frontend and/or backend)
# 3. Test locally
npm run build                 # TypeScript + Next.js build check
npm run test                  # Vitest unit tests
npx playwright test           # E2E tests (port 3002)
cd ../backend && uv run pytest  # Backend integration tests

# 4. Commit and push — auto-deploys to production
git add -A && git commit -m "feat: your feature"
git push origin main
```

### Key Differences to Be Aware Of

1. **Database URL format:** Local uses `localhost:5434`, production uses `aws-1-eu-west-1.pooler.supabase.com:6543`. The pooler requires `statement_cache_size=0` for asyncpg (`backend/app/database.py`) and `prepare: false` plus `max_pipeline: 1` for postgres.js (`frontend/src/lib/db/index.ts`) — all already handled.

2. **Image storage:** Local dev writes to `uploads/` on disk. Production uses Supabase Storage. The code handles both paths automatically:
   - Frontend: `supabase-storage.ts` handles uploads; `SUPABASE_URL` env var presence controls the path
   - Backend: `resolved_image_path()` tries local disk first, falls back to Supabase download
   - Backend AI image gen: checks `settings.supabase_url` — if set, uploads to Supabase; otherwise writes locally

3. **CORS:** Local backend allows `localhost:3001`. Production restricts to `https://rezeptmeister.vercel.app` via `CORS_ORIGINS_RAW`.

4. **Debug mode:** Local backend has `DEBUG=true` (enables `/docs`). Production has `DEBUG=false`.

### Dependency updates

`.github/dependabot.yml` makes Dependabot open grouped pull requests every Monday (06:00 Europe/Zurich), separately for `frontend/` (npm) and `backend/` (uv), plus one PR for the GitHub Actions used in `.github/workflows`:

- **`sicherheit`**: all security fixes in one PR. This needs *Dependabot security updates* switched on (GitHub → Settings → Advanced Security).
- **`minor-und-patch`**: non-breaking version updates in one PR. Major updates arrive one PR each, because they may need code changes.

Every Dependabot PR runs through [CI](#continuous-integration-github-actions). Merging deploys to production, so only merge when CI is green. CI does not cover the mobile WebKit projects or the Docker image; for PRs that touch `backend/` or UI code, also check:

```bash
gh pr checkout <nr>
cd frontend && npx playwright test --project=mobile-safari --project=mobile-chrome --project=tablet
docker compose build backend && docker compose up -d backend   # container must turn healthy
```

Rules for doing it by hand:

- **Vulnerable transitive packages** (npm or uv): update only the lockfile (`npm update <pkg>`, `uv lock --upgrade-package <pkg>`). Do not add them to `package.json` or `pyproject.toml`.
- **Vulnerable direct dependencies**: raise the lower bound in the manifest, so a fresh lock can never resolve back to a vulnerable release. In `pyproject.toml`, add a comment naming the advisory, as for `Pillow`.
- **Check both**: `npm audit` must report 0 vulnerabilities, and `gh api -X GET repos/hwitzthum/Rezeptmeister/dependabot/alerts -f state=open` must be empty once the merge reaches `main`.

### Production Deployment Checklist

- [ ] `npm run test` passes
- [ ] `npm run build` completes with 0 TypeScript errors
- [ ] `npm run lint` is clean
- [ ] `uv run pytest` passes
- [ ] `npx playwright test` passes
- [ ] All environment variables set in hosting platform
- [ ] Database migrations applied (`alembic upgrade head`)
- [ ] Dark mode tested
- [ ] Mobile responsive tested
- [ ] Offline mode tested

---

## Troubleshooting

### "Port 3001 already in use"

```bash
lsof -i :3001
kill -9 <PID>
```

### "Database connection refused"

```bash
# Check containers
docker compose ps
docker compose logs db

# Test connection (host port is 5434, not 5432)
psql postgresql://rezeptmeister:localdev@localhost:5434/rezeptmeister -c "SELECT 1"
```

### "NextAuth login fails"

- Confirm `NEXTAUTH_SECRET` is non-empty
- Confirm `NEXTAUTH_URL` matches the current origin
- Clear cookies: DevTools → Application → Cookies → Delete All
- Verify user status is `approved`:
  ```sql
  SELECT email, status FROM users;
  ```

### "AI features unavailable"

- Set a Gemini API key at `/einstellungen`
- The error's `code` tells which case it is (`no_api_key`, `api_key_unreadable`, `invalid_key`, see [AI Features](#ai-features))
- Verify the key is valid in Google AI Studio
- Check the `users` table has a non-null `api_key_encrypted` for your user

### "Wishes cannot be sent or loaded"

- «… zurzeit nicht übermittelt werden» (503): `GITHUB_ISSUES_TOKEN` is not set
- «… konnte nicht gesendet werden» / «… nicht geladen werden» (502): GitHub rejected the call. The server log shows the status: `HTTP 401` = token expired or revoked, `HTTP 403`/`404` = permission or repository missing on the token

### "Embedding service returns 401"

- Gemini key is missing or expired
- Confirm `INTERNAL_SECRET` matches between frontend and backend

### "Images not showing" (Production)

- Images are served via 302 redirect to Supabase Storage CDN
- Check that `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set in both Vercel and Render
- Verify the `recipe-images` bucket exists in Supabase Dashboard → Storage
- Check `next.config.ts` has the Supabase hostname in `images.remotePatterns`
- Hard-refresh browser: `Cmd+Shift+R`

### "Images not showing" (Local Dev)

- Confirm `uploads/` directory exists at the project root
- List thumbnails: `ls uploads/thumbnails/`

### "Render backend returns 502 on AI image generation"

- Gemini image generation is non-deterministic — the model sometimes returns text-only responses
- The backend retries up to 3 times automatically
- Check Render logs: Dashboard → `rezeptmeister-api` → Logs
- Verify Gemini API key is valid and has image generation quota

### "Render backend is slow (30-60s response)"

- Render free tier sleeps after 15 minutes of inactivity
- First request after sleep triggers a cold start (~30-60s)
- Subsequent requests are fast until the next sleep cycle

### "E2E tests time out"

- Playwright starts its own dev server on port 3002 (`webServer` in `playwright.config.ts`, with `DISABLE_RATE_LIMIT=true` and `NEXTAUTH_URL=http://localhost:3002`); a running `npm run dev` on 3001 is not used. A server already listening on 3002 is reused (`reuseExistingServer`) — if it was started without those two variables, stop it and let Playwright start its own
- Docker services must be running: `docker compose up -d`
- Increase timeout in `playwright.config.ts`: `timeout: 30_000`

### "Executable doesn't exist at .../webkit-.../pw_run.sh"

The mobile projects `mobile-safari` and `tablet` run on WebKit, which is not installed by default:

```bash
cd frontend && npx playwright install webkit
```

### "Camera button does nothing on my phone"

`getUserMedia` and the file input's `capture` attribute require a secure context. A LAN address such
as `http://192.168.1.20:3001` is not one — use HTTPS (the Vercel preview URL or a tunnel). The same
applies to the Service Worker, so offline mode will be missing too.

### "The installed app shows an old version"

The Service Worker serves the previous build until it activates. Close every tab of the app (or use
*Entwickler → Website-Daten löschen* on iOS) and reopen it. The registration logs
`[SW] Neue Version aktiviert.` to the console once the new worker takes over.

### "Rate limiting blocks requests in development"

Check and adjust limits in `frontend/src/lib/rate-limit.ts`. A blocked request answers `429` with `Retry-After` (seconds until the window frees up); successful responses carry no rate-limit headers. `DISABLE_RATE_LIMIT=true` switches the limiter off for local runs; in production it throws at startup.

### Access FastAPI Swagger Docs

`docker-compose.yml` does not publish port 8000, and FastAPI serves its docs only with `DEBUG=true`. Every route except `/health` also requires the `X-Internal-Token` header. Run the backend outside Docker to inspect the API:

```bash
cd backend && DEBUG=true uv run uvicorn app.main:app --reload --port 8100
curl -H "X-Internal-Token: $INTERNAL_SECRET" http://localhost:8100/openapi.json
```

### View Alembic Migration History

```bash
docker compose exec backend uv run alembic history
```

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Follow the conventions:
   - All UI text in **German (Swiss "ss", not "ß")**
   - Swiss units throughout
   - TypeScript strict mode
   - Accessibility: WCAG 2.1 AA minimum (`aria-label`, `aria-expanded`)
   - Zod validation on every API route entry point
   - Rate limiting on every new API endpoint
4. Tests required: unit + E2E (and backend Pytest if touching FastAPI)
5. `npm run build` must pass with 0 errors before opening a PR
6. Open a pull request with a clear description of the change

---

## Roadmap

- [ ] Mobile app (React Native)
- [ ] Collaborative recipes (multi-user editing)
- [ ] Recipe versioning (track changes over time)
- [ ] Advanced nutrition tracking and targets
- [ ] Grocery delivery integration
- [ ] Social sharing and community ratings
- [ ] Voice-controlled cooking mode
- [ ] Persistent pantry with expiry dates (feeds «Was kann ich kochen?» and the shopping list)
- [ ] Household sharing (shared shopping list and meal plan)

---

## Acknowledgments

- **Next.js & React** — Modern web framework
- **FastAPI** — Fast, async Python backend
- **PostgreSQL & pgvector** — Reliable database with native vector search
- **Google Gemini** — AI embeddings, OCR, and content generation
- **Tailwind CSS** — Utility-first styling
- **Playwright** — Comprehensive E2E testing

Built for Swiss home cooks.  
*Last updated: 2026-08-30*
