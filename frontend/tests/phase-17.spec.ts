/**
 * Phase 17 -- PWA & Offline-Zugang
 *
 * Voraussetzungen:
 * - PostgreSQL laeuft (docker compose up -d)
 * - Dev-Server via playwright.config.ts auf Port 3002
 *
 * Alle Tests sind self-contained.
 */

import { test, expect } from "@playwright/test";
import { loginAdmin, warteAufSeitenruhe } from "./mobile-helpers";
import fs from "fs";
import path from "path";

// ── Env ──────────────────────────────────────────────────────────────────────

function loadEnvVar(varName: string): string {
  if (process.env[varName]) return process.env[varName]!;
  const envPath = path.resolve(__dirname, "../../.env");
  if (fs.existsSync(envPath)) {
    const m = fs
      .readFileSync(envPath, "utf-8")
      .match(new RegExp(`^${varName}=(.+)$`, "m"));
    if (m) return m[1].trim();
  }
  return "";
}

const ADMIN_EMAIL = loadEnvVar("TEST_ADMIN_EMAIL");
const ADMIN_PASSWORD = loadEnvVar("TEST_ADMIN_PASSWORD");
const CREDS_AVAILABLE = Boolean(ADMIN_EMAIL && ADMIN_PASSWORD);

const RUN_ID = Date.now().toString(36);

// ── Helpers ──────────────────────────────────────────────────────────────────


async function createRecipeViaApi(
  page: import("@playwright/test").Page,
  suffix: string,
): Promise<string> {
  const resp = await page.evaluate(
    async (args: { title: string }) => {
      const res = await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: args.title,
          instructions: "Schritt 1: Kartoffeln kochen.\nSchritt 2: Servieren.",
          servings: 4,
          totalTimeMinutes: 30,
          difficulty: "einfach",
          category: "Hauptgericht",
          ingredients: [
            { name: "Kartoffeln", amount: 500, unit: "g", sortOrder: 0, isOptional: false },
            { name: "Butter", amount: 2, unit: "EL", sortOrder: 1, isOptional: false },
            { name: "Salz", amount: 1, unit: "TL", sortOrder: 2, isOptional: true },
          ],
        }),
      });
      if (!res.ok) return { error: await res.text() };
      return res.json();
    },
    { title: `P17-${suffix}-${RUN_ID}` },
  );
  if ("error" in resp)
    throw new Error(`Rezept erstellen fehlgeschlagen: ${resp.error}`);
  return (resp as { id: string }).id;
}

async function deleteRecipeViaApi(
  page: import("@playwright/test").Page,
  id: string,
) {
  await page.evaluate(async (recipeId: string) => {
    await fetch(`/api/recipes/${recipeId}`, { method: "DELETE" });
  }, id);
}

// ── Tests ────────────────────────────────────────────────────────────────────

test.describe("Phase 17 – PWA & Offline-Zugang", () => {
  test.skip(
    !CREDS_AVAILABLE,
    "TEST_ADMIN_EMAIL und TEST_ADMIN_PASSWORD muessen gesetzt sein",
  );

  // ── 17.1 Manifest ──────────────────────────────────────────────────────────

  test("17.1 Web App Manifest wird korrekt ausgeliefert", async ({
    request,
  }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.status()).toBe(200);

    const manifest = await res.json();
    expect(manifest.name).toBe("Rezeptmeister");
    expect(manifest.short_name).toBe("Rezeptmeister");
    expect(manifest.theme_color).toBe("#C24D2C");
    expect(manifest.background_color).toBe("#FFF8F0");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons).toBeDefined();
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    // Verify icons are reachable
    for (const icon of manifest.icons) {
      const iconRes = await request.get(icon.src);
      expect(iconRes.status()).toBe(200);
    }
  });

  // ── 17.2 Service Worker Registration ───────────────────────────────────────

  test("17.2 Service Worker registriert sich", async ({ page }) => {
    await loginAdmin(page);

    // Check that sw.js is served
    const swRes = await page.request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    const swText = await swRes.text();
    expect(swText).toContain("rezeptmeister");
  });

  // ── 17.3 Offline-Toggle-Button sichtbar ────────────────────────────────────

  test("17.3 Offline-Toggle-Button erscheint auf Rezeptdetailseite", async ({
    page,
  }) => {
    await loginAdmin(page);
    const recipeId = await createRecipeViaApi(page, "toggle");

    await page.goto(`/rezepte/${recipeId}`);
    const toggle = page.getByTestId("offline-toggle");
    await expect(toggle).toBeVisible({ timeout: 5_000 });

    // Cleanup
    await deleteRecipeViaApi(page, recipeId);
  });

  // ── 17.4 Rezept offline speichern ──────────────────────────────────────────

  test("17.4 Rezept kann offline gespeichert werden", async ({ page }) => {
    await loginAdmin(page);
    const recipeId = await createRecipeViaApi(page, "cache");

    await page.goto(`/rezepte/${recipeId}`);
    const toggle = page.getByTestId("offline-toggle");
    await expect(toggle).toBeVisible({ timeout: 5_000 });

    // Click to cache offline
    await toggle.click();

    // Wait for success toast
    await expect(page.getByText("Rezept offline gespeichert")).toBeVisible({
      timeout: 10_000,
    });

    // Verify in IndexedDB via raw API (composite key userId:recipeId).
    // Ohne Versionsnummer oeffnen: die DB-Version waechst mit den Features
    // (SPEC_1 4.2 hebt sie auf 3); eine fest verdrahtete kleinere Version
    // wirft VersionError und liefe ueber onerror still ins Leere.
    const isCached = await page.evaluate(
      async (rid: string) => {
        // Get current userId from session
        const session = await fetch("/api/auth/session").then((r) => r.json());
        const userId = session?.user?.id;
        if (!userId) return false;
        const compositeKey = `${userId}:${rid}`;
        return new Promise<boolean>((resolve) => {
          const req = indexedDB.open("rezeptmeister-offline");
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("recipes", "readonly");
            const store = tx.objectStore("recipes");
            const get = store.get(compositeKey);
            get.onsuccess = () => resolve(!!get.result);
            get.onerror = () => resolve(false);
          };
          req.onerror = () => resolve(false);
        });
      },
      recipeId,
    );
    expect(isCached).toBe(true);

    // Cleanup
    await deleteRecipeViaApi(page, recipeId);
  });

  // ── 17.5 Offline-Seite zeigt gespeicherte Rezepte ─────��───────────────────

  test("17.5 Offline-Seite listet gespeicherte Rezepte", async ({ page }) => {
    await loginAdmin(page);
    const recipeId = await createRecipeViaApi(page, "list");

    // Navigate to recipe and cache it
    await page.goto(`/rezepte/${recipeId}`);
    await warteAufSeitenruhe(page);
    await page.getByTestId("offline-toggle").click();
    await expect(page.getByText("Rezept offline gespeichert")).toBeVisible({
      timeout: 10_000,
    });

    // Navigate to offline page
    await page.goto("/offline");
    const list = page.getByTestId("offline-recipe-list");
    await expect(list).toBeVisible({ timeout: 5_000 });

    // Should contain our recipe
    await expect(list).toContainText(`P17-list-${RUN_ID}`);

    // Cleanup
    await deleteRecipeViaApi(page, recipeId);
  });

  // ── 17.6 Offline-Rezeptansicht ─────────────────────────────────────────────

  test("17.6 Offline-Rezeptansicht zeigt Rezeptdaten aus IndexedDB", async ({
    page,
  }) => {
    await loginAdmin(page);
    const recipeId = await createRecipeViaApi(page, "view");

    // Cache the recipe
    await page.goto(`/rezepte/${recipeId}`);
    await warteAufSeitenruhe(page);
    await page.getByTestId("offline-toggle").click();
    await expect(page.getByText("Rezept offline gespeichert")).toBeVisible({
      timeout: 10_000,
    });

    // Navigate to offline recipe viewer directly
    await page.goto(`/offline/rezept?id=${recipeId}`);

    // Verify recipe content is rendered from IndexedDB
    const title = page.getByTestId("offline-recipe-title");
    await expect(title).toBeVisible({ timeout: 5_000 });
    await expect(title).toContainText(`P17-view-${RUN_ID}`);

    // Check ingredients are shown
    const ingredients = page.getByTestId("offline-ingredients");
    await expect(ingredients).toBeVisible();
    await expect(ingredients).toContainText("Kartoffeln");
    await expect(ingredients).toContainText("Butter");

    // Check instructions are shown
    const instructions = page.getByTestId("offline-instructions");
    await expect(instructions).toBeVisible();
    await expect(instructions).toContainText("Kartoffeln kochen");

    // Check servings scaler
    const servings = page.getByTestId("offline-servings");
    await expect(servings).toHaveText("4");

    // Cleanup
    await deleteRecipeViaApi(page, recipeId);
  });

  // ── 17.7 Offline-Speicherung entfernen ─────────────────────────────────────

  test("17.7 Offline-Speicherung kann entfernt werden", async ({ page }) => {
    await loginAdmin(page);
    const recipeId = await createRecipeViaApi(page, "uncache");

    // Cache the recipe
    await page.goto(`/rezepte/${recipeId}`);
    await warteAufSeitenruhe(page);
    await page.getByTestId("offline-toggle").click();
    await expect(page.getByText("Rezept offline gespeichert")).toBeVisible({
      timeout: 10_000,
    });

    // Click again to uncache
    await page.getByTestId("offline-toggle").click();
    await expect(page.getByText("Offline-Speicherung entfernt")).toBeVisible({
      timeout: 10_000,
    });

    // Verify removed from IndexedDB via raw API (composite key).
    // Ohne Versionsnummer oeffnen - sonst laesst ein VersionError diesen Test
    // gruen laufen, ohne das Entfernen tatsaechlich zu pruefen.
    const isCached = await page.evaluate(
      async (rid: string) => {
        const session = await fetch("/api/auth/session").then((r) => r.json());
        const userId = session?.user?.id;
        if (!userId) return false;
        const compositeKey = `${userId}:${rid}`;
        return new Promise<boolean>((resolve) => {
          const req = indexedDB.open("rezeptmeister-offline");
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction("recipes", "readonly");
            const store = tx.objectStore("recipes");
            const get = store.get(compositeKey);
            get.onsuccess = () => resolve(!!get.result);
            get.onerror = () => resolve(false);
          };
          req.onerror = () => resolve(false);
        });
      },
      recipeId,
    );
    expect(isCached).toBe(false);

    // Cleanup
    await deleteRecipeViaApi(page, recipeId);
  });

  // ── 17.8 Abmelden leert den Cache des Service Workers ──────────────────────

  test("17.8 Nach dem Abmelden bleiben keine Benutzerdaten im Cache", async ({
    page,
  }) => {
    const cachedPaths = () =>
      page.evaluate(async () => {
        const paths: string[] = [];
        for (const name of await caches.keys()) {
          const requests = await (await caches.open(name)).keys();
          paths.push(...requests.map((r) => new URL(r.url).pathname));
        }
        return paths;
      });

    await loginAdmin(page);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    // Der Service Worker speichert jede Antwort, auch Seiten mit Kontodaten.
    await page.evaluate(() => fetch("/einkaufsliste").then((r) => r.text()));
    await expect.poll(cachedPaths).toContain("/einkaufsliste");

    await page.goto("/mehr");
    await warteAufSeitenruhe(page);
    await page.getByTestId("mehr-signout").click();
    await page.waitForURL(/\/auth\/anmelden/);

    await expect.poll(cachedPaths).not.toContain("/einkaufsliste");
    // Die App-Huelle bleibt, sonst funktionierte die Offline-Seite nicht mehr.
    expect(await cachedPaths()).toContain("/offline");

    // Nach erneuter Anmeldung ist die Einkaufsliste wieder offline verfuegbar.
    await loginAdmin(page);
    await expect.poll(cachedPaths, { timeout: 20_000 }).toContain("/einkaufsliste");
  });

  // ── 17.9 Offline-Rezepte nach dem Abmelden ─────────────────────────────────

  test("17.9 Nach dem Abmelden zeigt /offline keine Rezepte der letzten Person", async ({
    page,
  }) => {
    await loginAdmin(page);
    const recipeId = await createRecipeViaApi(page, "signout");
    await page.goto(`/rezepte/${recipeId}`);
    await warteAufSeitenruhe(page);
    await page.getByTestId("offline-toggle").click();
    await expect(page.getByText("Rezept offline gespeichert")).toBeVisible({
      timeout: 10_000,
    });

    await page.goto("/mehr");
    await warteAufSeitenruhe(page);
    await page.getByTestId("mehr-signout").click();
    await page.waitForURL(/\/auth\/anmelden/);
    const offlineUserId = () =>
      page.evaluate(() => localStorage.getItem("offlineUserId"));
    await expect.poll(offlineUserId).toBeNull();

    await page.goto("/offline");
    await expect(page.getByText("Keine Rezepte offline gespeichert")).toBeVisible();
    await expect(page.getByText(`P17-signout-${RUN_ID}`)).toHaveCount(0);

    // Nach erneuter Anmeldung ist das Rezept ohne neues Speichern wieder da.
    await loginAdmin(page);
    await expect.poll(offlineUserId).not.toBeNull();
    await page.goto("/offline");
    await expect(page.getByTestId("offline-recipe-list")).toContainText(
      `P17-signout-${RUN_ID}`,
    );

    // Cleanup
    await deleteRecipeViaApi(page, recipeId);
  });

  // ── 17.10 Warteschlange einer anderen Person ───────────────────────────────

  test("17.10 Offene Änderungen einer anderen Person werden nicht gesendet", async ({
    page,
  }) => {
    await loginAdmin(page);
    await page.goto("/einkaufsliste");
    await warteAufSeitenruhe(page);

    // Zustand, den eine abgelaufene Sitzung einer anderen Person hinterlaesst.
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          localStorage.setItem("offlineUserId", "andere-person");
          const req = indexedDB.open("rezeptmeister-offline");
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const tx = req.result.transaction("pendingOps", "readwrite");
            tx.objectStore("pendingOps").add({
              userId: "andere-person",
              kind: "clear",
              payload: {},
              createdAt: Date.now(),
            });
            tx.oncomplete = () => {
              req.result.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
    );

    const deletes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "DELETE") deletes.push(r.url());
    });
    await page.goto("/");
    await warteAufSeitenruhe(page);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("offlineUserId")))
      .not.toBe("andere-person");
    // Auch der Replay beim Zurueckkehren in die App darf nichts senden.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(1_000);
    expect(deletes).toEqual([]);
  });
});
