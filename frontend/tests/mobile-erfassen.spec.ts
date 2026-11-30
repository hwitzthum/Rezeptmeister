/**
 * C1.3 — Rezept erfassen vom Handy aus.
 *
 * Zwei Zusagen:
 *   1. Das [+] der Tab-Leiste oeffnet ein Sheet, das zu allen drei Wegen fuehrt
 *      (abfotografieren, von URL, manuell).
 *   2. Ein mehrseitiges Rezept erzeugt **einen** OCR-Aufruf mit beiden
 *      Bild-IDs in Seitenreihenfolge — nicht zwei Einzelaufrufe.
 *
 * Gemini ist bewusst abgefangen: geprueft wird der Aufruf-Vertrag (4.1), nicht
 * die Erkennungsqualitaet. Die gehoert in die manuelle Abnahme D.5.
 */

import type { APIRequestContext, Browser, Page, Request, TestInfo } from "@playwright/test";
import {
  test,
  expect,
  CREDS_AVAILABLE,
  RUN_ID,
  STORAGE_STATE,
  isPhoneLayout,
  warteAufSeitenruhe,
} from "./mobile-helpers";
import {
  acquireLock,
  holdsLock,
  releaseLock,
  GEMINI_KEY_LOCK,
} from "./helpers/shared-lock";

test.skip(!CREDS_AVAILABLE, "TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD fehlen in .env");

/** 1x1-PNG — reicht fuer Upload und Thumbnail, haelt den Lauf schnell. */
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

function ocrStub(title: string) {
  return {
    recipes: [
      {
        title,
        description: "Aus zwei Buchseiten zusammengefuehrt.",
        servings: 4,
        prep_time_minutes: 15,
        cook_time_minutes: 30,
        difficulty: "einfach",
        ingredients: [
          { name: "Mehl", amount: 500, unit: "g" },
          { name: "Butter", amount: 2, unit: "EL" },
        ],
        instructions: "Schritt 1: Teig kneten.\nSchritt 2: Backen.",
        tags: ["Backen"],
        source_type: "ocr",
      },
    ],
  };
}

/**
 * Platzhalter-Schluessel: «Rezept erkennen» ist ohne gespeicherten Schluessel
 * gesperrt. Gemini sieht ihn nie, `/api/ai/ocr` ist in diesen Tests abgefangen.
 */
const DUMMY_KEY = "AIza-playwright-mobile-dummy";

/**
 * Speichert (`apiKey`) oder loescht (`null`) den Schluessel des Testkontos.
 * Ueber den Request-Kontext (teilt die Cookies der Sitzung) statt `fetch` in
 * einer Seite: In WebKit brach `fetch` mit «Load failed» ab, wenn die Seite
 * waehrenddessen noch navigierte.
 */
async function setzeSchluessel(request: APIRequestContext, apiKey: string | null) {
  const res =
    apiKey === null
      ? await request.delete("/api/settings/api-key")
      : await request.put("/api/settings/api-key", {
          data: { apiKey, provider: "gemini" },
        });
  expect(res.status()).toBe(200);
}

/** Wie `setzeSchluessel`, fuer Hooks ohne eigene Seite. */
async function setzeSchluesselImHook(
  browser: Browser,
  testInfo: TestInfo,
  apiKey: string | null,
) {
  const context = await browser.newContext({
    storageState: STORAGE_STATE,
    baseURL: testInfo.project.use.baseURL ?? "http://localhost:3002",
  });
  try {
    await setzeSchluessel(context.request, apiKey);
  } finally {
    await context.close();
  }
}

/** Faengt `/api/ai/ocr` ab und protokolliert jeden Aufruf. */
async function stubOcr(page: Page, title: string) {
  const calls: Request[] = [];
  await page.route("**/api/ai/ocr", async (route) => {
    calls.push(route.request());
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(ocrStub(title)),
    });
  });
  return calls;
}

test.describe("C1.3 — Das [+]-Sheet", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.locator("h1").first().waitFor({ state: "visible", timeout: 15_000 });
    // Vor der Hydration ist [+] ein gewoehnlicher Link: der Tap navigiert dann
    // direkt nach /rezepte/neu, statt das Sheet zu oeffnen — die Aktionen darin
    // erscheinen nie und der Test laeuft in den Timeout.
    await warteAufSeitenruhe(page);
  });

  test("fuehrt zum Abfotografieren", async ({ page }) => {
    test.skip(!(await isPhoneLayout(page)), "Das [+] sitzt in der Tab-Leiste unter md");

    await page.getByTestId("nav-tab-rezepte-neu").tap();
    await expect(page.getByTestId("create-sheet")).toBeVisible();
    await page.getByTestId("create-action-scannen").tap();
    await expect(page).toHaveURL(/\/rezepte\/scannen$/);
  });

  test("fuehrt zum URL-Import", async ({ page }) => {
    test.skip(!(await isPhoneLayout(page)), "Das [+] sitzt in der Tab-Leiste unter md");

    await page.getByTestId("nav-tab-rezepte-neu").tap();
    await page.getByTestId("create-action-url").tap();
    await expect(page.getByTestId("url-import-step-url")).toBeVisible();
    await expect(page.getByTestId("url-import-input")).toBeVisible();
  });

  test("fuehrt zum manuellen Formular", async ({ page }) => {
    test.skip(!(await isPhoneLayout(page)), "Das [+] sitzt in der Tab-Leiste unter md");

    await page.getByTestId("nav-tab-rezepte-neu").tap();
    await page.getByTestId("create-action-manuell").tap();
    await expect(page).toHaveURL(/\/rezepte\/neu$/);
  });
});

test.describe("C1.3 — Mehrseitiger Scan", () => {
  // Der Schluessel haengt am gemeinsamen Testkonto; andere Dateien loeschen ihn
  // oder brauchen einen echten. Siehe tests/helpers/shared-lock.ts.
  test.beforeAll(async ({ browser }, testInfo) => {
    await acquireLock(GEMINI_KEY_LOCK);
    await setzeSchluesselImHook(browser, testInfo, DUMMY_KEY);
  });
  // Aufraeumen und Freigabe in einem Hook, sonst kaeme die Freigabe zuerst.
  test.afterAll(async ({ browser }, testInfo) => {
    try {
      if (!holdsLock(GEMINI_KEY_LOCK)) return;
      await setzeSchluesselImHook(browser, testInfo, null);
    } finally {
      releaseLock(GEMINI_KEY_LOCK);
    }
  });

  test("zwei Seiten ergeben genau einen OCR-Aufruf mit zwei imageIds", async ({ page }) => {
    const title = `Scan-${RUN_ID}`;
    const calls = await stubOcr(page, title);

    await page.goto("/rezepte/scannen");
    await expect(page.getByTestId("scan-galerie-button")).toBeVisible();
    await warteAufSeitenruhe(page);

    await page.getByTestId("scan-galerie-input").setInputFiles([
      { name: "seite-1.png", mimeType: "image/png", buffer: PNG_1PX },
      { name: "seite-2.png", mimeType: "image/png", buffer: PNG_1PX },
    ]);

    // Beide Seiten stehen in der Liste, in der Reihenfolge der Auswahl.
    await expect(page.getByTestId("scan-seite")).toHaveCount(2);

    await page.getByTestId("scan-start-ocr").tap();

    // Ergebnis erscheint — der Upload beider Seiten lief also durch.
    await expect(page.getByTestId("scan-ergebnis")).toBeVisible({ timeout: 60_000 });

    // Der Vertrag: ein Aufruf, zwei IDs, Seitenreihenfolge erhalten.
    expect(calls).toHaveLength(1);
    const body = calls[0].postDataJSON() as { imageIds?: string[] };
    expect(Array.isArray(body.imageIds)).toBe(true);
    expect(body.imageIds).toHaveLength(2);
    expect(new Set(body.imageIds)).toHaveProperty("size", 2);
    for (const id of body.imageIds!) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    }

    // Genau ein Rezept, nicht zwei — die Zusammenfuehrung ist strukturell garantiert.
    // Das erste Textfeld der Vorschau traegt den Titel des erkannten Rezepts.
    await expect(
      page.getByTestId("scan-ergebnis").locator('input[type="text"]').first(),
    ).toHaveValue(title);
  });

  test("mehr als zehn Seiten werden abgelehnt, bevor ein Aufruf entsteht", async ({ page }) => {
    const calls = await stubOcr(page, `Scan-Limit-${RUN_ID}`);

    await page.goto("/rezepte/scannen");
    await expect(page.getByTestId("scan-galerie-button")).toBeVisible();
    await warteAufSeitenruhe(page);

    await page.getByTestId("scan-galerie-input").setInputFiles(
      Array.from({ length: 11 }, (_, i) => ({
        name: `seite-${i + 1}.png`,
        mimeType: "image/png",
        buffer: PNG_1PX,
      })),
    );

    await expect(page.getByTestId("scan-seite")).toHaveCount(10);
    expect(calls).toHaveLength(0);
  });

  test("eine kuratierte Backend-Meldung erscheint woertlich im Fehlerbanner", async ({ page }) => {
    // Regression (Prod, 2026-09-04): Geminis Rezitationsfilter sperrte die
    // Antwort auf Kochbuchseiten; die Nutzerin sah nur «Ungueltige Anfrage».
    // Der Proxy reicht kuratierte 422-Meldungen jetzt durch — der Scan-Dialog
    // muss sie anzeigen und zum Sammeln zurueckkehren, statt haengen zu bleiben.
    const meldung =
      "Der KI-Dienst hat die Texterkennung blockiert (Urheberrechtsfilter). " +
      "Bitte erneut versuchen oder die Seiten einzeln scannen.";
    await page.route("**/api/ai/ocr", (route) =>
      route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({ error: meldung }),
      }),
    );

    await page.goto("/rezepte/scannen");
    await expect(page.getByTestId("scan-galerie-button")).toBeVisible();
    await warteAufSeitenruhe(page);

    await page.getByTestId("scan-galerie-input").setInputFiles([
      { name: "seite-1.png", mimeType: "image/png", buffer: PNG_1PX },
      { name: "seite-2.png", mimeType: "image/png", buffer: PNG_1PX },
    ]);
    await expect(page.getByTestId("scan-seite")).toHaveCount(2);
    await page.getByTestId("scan-start-ocr").tap();

    await expect(page.getByTestId("scan-fehler")).toHaveText(meldung, { timeout: 60_000 });
    // Zurueck im Sammelmodus: die Seiten bleiben erhalten, ein neuer Versuch ist moeglich.
    await expect(page.getByTestId("scan-seite")).toHaveCount(2);
    await expect(page.getByTestId("scan-start-ocr")).toBeEnabled();
  });

  test("ein Schluesselfehler im Fehlerbanner verlinkt auf die Einstellungen", async ({ page }) => {
    const meldung =
      "KI-Schlüssel ungültig oder ohne Berechtigung — bitte in den Einstellungen prüfen.";
    await page.route("**/api/ai/ocr", (route) =>
      route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({ error: meldung, code: "invalid_key" }),
      }),
    );

    await page.goto("/rezepte/scannen");
    await expect(page.getByTestId("scan-galerie-button")).toBeVisible();
    await warteAufSeitenruhe(page);

    await page.getByTestId("scan-galerie-input").setInputFiles([
      { name: "seite-1.png", mimeType: "image/png", buffer: PNG_1PX },
    ]);
    await expect(page.getByTestId("scan-seite")).toHaveCount(1);
    await page.getByTestId("scan-start-ocr").tap();

    const banner = page.getByTestId("scan-fehler");
    await expect(banner).toContainText(meldung, { timeout: 60_000 });
    const link = banner.getByTestId("api-key-einstellungen-link");
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/einstellungen");
  });

  test("ohne Schluessel: Hinweis mit Link, Erkennen gesperrt, kein Upload", async ({ page }) => {
    // Prod, 2026-11-29: Ohne gespeicherten Schluessel lud die Seite erst alle
    // Fotos hoch und scheiterte dann. Jetzt sagt sie es vorher.
    await setzeSchluessel(page.request, null);
    try {
      const uploads: Request[] = [];
      page.on("request", (req) => {
        if (req.url().includes("/api/images/upload")) uploads.push(req);
      });

      await page.goto("/rezepte/scannen");
      const hinweis = page.getByTestId("scan-kein-schluessel");
      await expect(hinweis).toBeVisible();
      await expect(
        hinweis.getByRole("link", { name: /in den Einstellungen hinterlegen/ }),
      ).toHaveAttribute("href", "/einstellungen");
      await warteAufSeitenruhe(page);

      await page.getByTestId("scan-galerie-input").setInputFiles([
        { name: "seite-1.png", mimeType: "image/png", buffer: PNG_1PX },
      ]);
      await expect(page.getByTestId("scan-seite")).toHaveCount(1);
      await expect(page.getByTestId("scan-start-ocr")).toBeDisabled();
      expect(uploads).toHaveLength(0);
    } finally {
      await setzeSchluessel(page.request, DUMMY_KEY);
    }
  });
});
