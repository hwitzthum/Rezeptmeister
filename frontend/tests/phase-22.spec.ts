/**
 * Phase 22 -- Wuensche: Formular, Statusliste und Fehlerfaelle.
 *
 * `/api/wuensche` wird im Browser gestubbt: kein Testlauf darf ein Issue im
 * oeffentlichen Repo anlegen. Den Aufruf an GitHub deckt
 * src/app/api/wuensche/__tests__/route.test.ts ab.
 */

import { test, expect, type Page } from "@playwright/test";
import { CREDS_AVAILABLE, loginAdmin, warteAufSeitenruhe } from "./mobile-helpers";

const BESTAND = [
  { nummer: 3, art: "wunsch", titel: "Vorratsliste", status: "offen", erstelltAm: "2026-12-18T09:00:00Z" },
  { nummer: 2, art: "problem", titel: "Timer bleibt stumm", status: "umgesetzt", erstelltAm: "2026-12-10T09:00:00Z" },
  { nummer: 1, art: "wunsch", titel: "Sprachsteuerung", status: "nicht_geplant", erstelltAm: "2026-12-01T09:00:00Z" },
];

interface Antwort {
  status: number;
  body: unknown;
}

/** Stubbt GET und POST; gibt die gesendeten Eingaben zur Pruefung zurueck. */
async function stubApi(
  page: Page,
  { liste = { status: 200, body: { wuensche: BESTAND } }, senden }: { liste?: Antwort; senden?: Antwort | "offline" } = {},
) {
  const gesendet: unknown[] = [];
  await page.route("**/api/wuensche", async (route) => {
    const istPost = route.request().method() === "POST";
    if (istPost) gesendet.push(route.request().postDataJSON());
    if (istPost && senden === "offline") return route.abort("internetdisconnected");
    const antwort = istPost ? (senden as Antwort) : liste;
    return route.fulfill({
      status: antwort.status,
      contentType: "application/json",
      body: JSON.stringify(antwort.body),
    });
  });
  return gesendet;
}

async function oeffne(page: Page) {
  await page.goto("/wuensche");
  await expect(page.getByRole("heading", { name: "Wünsche", exact: true })).toBeVisible();
  await warteAufSeitenruhe(page);
}

test("ohne Anmeldung antwortet die API mit 401", async ({ request }) => {
  expect((await request.get("/api/wuensche")).status()).toBe(401);
  expect((await request.post("/api/wuensche", { data: {} })).status()).toBe(401);
});

test.describe("Phase 22 – Wünsche", () => {
  test.skip(!CREDS_AVAILABLE, "TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD fehlen in .env");

  test.beforeEach(async ({ page }) => {
    await loginAdmin(page);
  });

  test("ueber die Sidebar erreichbar, zeigt Hinweis und Status", async ({ page }) => {
    await stubApi(page);
    await page.getByTestId("sidebar").getByRole("link", { name: "Wünsche" }).click();
    await expect(page).toHaveURL(/\/wuensche$/);

    await expect(page.getByText(/öffentlich auf GitHub sichtbar/)).toBeVisible();
    const zeilen = page.getByTestId("wuensche-liste").getByRole("listitem");
    await expect(zeilen).toHaveCount(3);
    await expect(zeilen.nth(0)).toContainText("Offen");
    await expect(zeilen.nth(1)).toContainText("Problem vom 10.12.2026");
    await expect(zeilen.nth(1)).toContainText("Umgesetzt");
    await expect(zeilen.nth(2)).toContainText("Nicht geplant");
  });

  test("Problem senden: Formular wird geleert, Eintrag steht zuoberst", async ({ page }) => {
    const gesendet = await stubApi(page, {
      senden: {
        status: 201,
        body: { wunsch: { nummer: 4, art: "problem", titel: "Bild fehlt", status: "offen", erstelltAm: "2026-12-19T09:00:00Z" } },
      },
    });
    await oeffne(page);

    await page.getByRole("button", { name: "Problem", exact: true }).click();
    await page.getByLabel("Titel").fill("  Bild fehlt ");
    await page.getByLabel("Beschreibung").fill("Nach dem Import ohne Bild.");
    await page.getByRole("button", { name: "Problem senden" }).click();

    await expect(page.getByText("Gesendet. Vielen Dank!")).toBeVisible();
    expect(gesendet).toEqual([
      { art: "problem", titel: "Bild fehlt", text: "Nach dem Import ohne Bild." },
    ]);
    await expect(page.getByLabel("Titel")).toHaveValue("");
    await expect(page.getByLabel("Beschreibung")).toHaveValue("");
    const zeilen = page.getByTestId("wuensche-liste").getByRole("listitem");
    await expect(zeilen).toHaveCount(4);
    await expect(zeilen.first()).toContainText("Bild fehlt");
  });

  for (const [name, senden, meldung] of [
    ["GitHub-Fehler", { status: 502, body: { error: "Der Wunsch konnte nicht gesendet werden." } }, /konnte nicht gesendet werden/],
    ["fehlendes Netz", "offline", /Keine Verbindung/],
  ] as const) {
    test(`${name}: Meldung erscheint, der Text bleibt stehen`, async ({ page }) => {
      await stubApi(page, { senden });
      await oeffne(page);
      await page.getByLabel("Titel").fill("Vorratsliste");
      await page.getByLabel("Beschreibung").fill("Mit Ablaufdatum.");
      await page.getByRole("button", { name: "Wunsch senden" }).click();

      await expect(page.getByTestId("wunsch-sendefehler")).toContainText(meldung);
      await expect(page.getByLabel("Titel")).toHaveValue("Vorratsliste");
      await expect(page.getByLabel("Beschreibung")).toHaveValue("Mit Ablaufdatum.");
      await expect(page.getByTestId("wuensche-liste").getByRole("listitem")).toHaveCount(3);
    });
  }

  test("leeres Formular wird nicht gesendet, beide Felder melden sich", async ({ page }) => {
    const gesendet = await stubApi(page);
    await oeffne(page);
    await page.getByRole("button", { name: "Wunsch senden" }).click();
    await expect(page.getByText(/mindestens 3 Zeichen/)).toBeVisible();
    await expect(page.getByText(/worum es geht/)).toBeVisible();
    expect(gesendet).toEqual([]);
  });

  test("Ladefehler laesst sich mit «Erneut laden» beheben", async ({ page }) => {
    await stubApi(page, { liste: { status: 502, body: { error: "Die Wünsche konnten nicht geladen werden." } } });
    await oeffne(page);
    await expect(page.getByText("Die Wünsche konnten nicht geladen werden.")).toBeVisible();

    await page.unroute("**/api/wuensche");
    await stubApi(page);
    await page.getByRole("button", { name: "Erneut laden" }).click();
    await expect(page.getByTestId("wuensche-liste").getByRole("listitem")).toHaveCount(3);
  });
});
