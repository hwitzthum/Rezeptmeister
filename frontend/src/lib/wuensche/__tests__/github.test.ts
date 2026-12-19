import { afterEach, describe, expect, it, vi } from "vitest";
import {
  alsReinerText,
  alsWunsch,
  baueIssue,
  geraetAus,
  type GitHubIssue,
} from "../github";
import { wunschSchema } from "../schema";

const ZWSP = "\u{200b}";

function issue(teil: Partial<GitHubIssue> = {}): GitHubIssue {
  return {
    number: 7,
    title: "Wunsch: Vorratsliste",
    state: "open",
    state_reason: null,
    created_at: "2026-12-19T10:00:00Z",
    ...teil,
  };
}

afterEach(() => vi.unstubAllEnvs());

describe("alsReinerText", () => {
  it("lässt gewöhnlichen Text samt Umlauten und Zeilenumbrüchen unverändert", () => {
    const text = "Schön wäre eine Liste.\n\n- z.B. für 4 Pers. (2 dl)";
    expect(alsReinerText(text)).toBe(text);
  });

  it("entschärft Erwähnungen und Issue-Verweise, auch als HTML-Entität", () => {
    expect(alsReinerText("@hwitzthum siehe #12")).toBe(
      `@${ZWSP}hwitzthum siehe #${ZWSP}12`,
    );
    expect(alsReinerText("&commat;hwitzthum")).toBe("\\&commat;hwitzthum");
  });

  it("macht unsichtbare Kommentare sichtbar", () => {
    expect(alsReinerText("<!-- geheim -->")).toBe("\\<!-- geheim -->");
    expect(alsReinerText("[x]: / (geheim)")).toBe("\\[x\\]: / (geheim)");
  });

  it("verhindert Bilder, Links und Codeblöcke", () => {
    expect(alsReinerText("![a](http://b.ch/c.png)")).toBe(
      "!\\[a\\](http://b.ch/c.png)",
    );
    expect(alsReinerText("```")).toBe("\\`\\`\\`");
  });

  it("lässt sich nicht mit einem eigenen Backslash aushebeln", () => {
    expect(alsReinerText("\\<b>")).toBe("\\\\\\<b>");
  });
});

describe("baueIssue", () => {
  it("setzt Präfix, Label, Gerät und Version", () => {
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abcdef1234567890");
    const gebaut = baueIssue(
      { art: "problem", titel: "Timer\n stumm", text: "Kein Ton." },
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)",
    );
    expect(gebaut.title).toBe("Problem: Timer stumm");
    expect(gebaut.labels).toEqual(["wunsch"]);
    expect(gebaut.body).toBe(
      "Kein Ton.\n\n---\nÜber die App gemeldet. Gerät: iPhone, App-Version: abcdef1",
    );
  });
});

describe("geraetAus", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", "iPhone"],
    ["Mozilla/5.0 (Linux; Android 16; Pixel 7)", "Android"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "iPad oder Mac"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "Windows"],
    ["curl/8", "unbekannt"],
    [null, "unbekannt"],
  ])("%s → %s", (userAgent, erwartet) => {
    expect(geraetAus(userAgent)).toBe(erwartet);
  });
});

describe("alsWunsch", () => {
  it("liest Art und Titel aus dem Präfix", () => {
    expect(alsWunsch(issue())).toEqual({
      nummer: 7,
      art: "wunsch",
      titel: "Vorratsliste",
      status: "offen",
      erstelltAm: "2026-12-19T10:00:00Z",
    });
    expect(alsWunsch(issue({ title: "Problem: Timer stumm" }))).toMatchObject({
      art: "problem",
      titel: "Timer stumm",
    });
  });

  it("zeigt von Hand gelabelte Issues ohne Präfix mit vollem Titel", () => {
    expect(alsWunsch(issue({ title: "Suche optimieren" }))).toMatchObject({
      art: "wunsch",
      titel: "Suche optimieren",
    });
  });

  it.each([
    ["open", null, "offen"],
    ["open", "reopened", "offen"],
    ["closed", "completed", "umgesetzt"],
    ["closed", null, "umgesetzt"],
    ["closed", "not_planned", "nicht_geplant"],
    ["closed", "duplicate", "nicht_geplant"],
  ])("Status %s/%s → %s", (state, state_reason, erwartet) => {
    expect(alsWunsch(issue({ state, state_reason })).status).toBe(erwartet);
  });
});

describe("wunschSchema", () => {
  it("entfernt unsichtbare Zeichen aus Titel und Text", () => {
    // Tag-Zeichen (ASCII-Schmuggel), Bidi-Steuerung, Zero-Width, Variation
    // Selector, Private Use, Escape
    const unsichtbar = String.fromCodePoint(
      0xe0041, 0xe0042, 0x202e, 0x2066, 0x200b, 0x200d, 0xfe0f, 0xe0100,
      0xe000, 0x1b,
    );
    expect(
      wunschSchema.parse({
        art: "wunsch",
        titel: `Vorrats${unsichtbar}liste`,
        text: `Erste Zeile${unsichtbar}\n\tZweite – «schön» 🍅`,
      }),
    ).toEqual({
      art: "wunsch",
      titel: "Vorratsliste",
      text: "Erste Zeile\n\tZweite – «schön» 🍅",
    });
    expect(
      wunschSchema.safeParse({ art: "wunsch", titel: unsichtbar, text: "x" })
        .success,
    ).toBe(false);
  });

  it("weist Leerraum, zu lange Eingaben und unbekannte Arten ab", () => {
    const gut = { art: "wunsch", titel: "Vorratsliste", text: "Bitte." };
    expect(wunschSchema.safeParse(gut).success).toBe(true);
    expect(wunschSchema.safeParse({ ...gut, titel: "   " }).success).toBe(false);
    expect(wunschSchema.safeParse({ ...gut, text: " \n " }).success).toBe(false);
    expect(
      wunschSchema.safeParse({ ...gut, titel: "a".repeat(101) }).success,
    ).toBe(false);
    expect(
      wunschSchema.safeParse({ ...gut, text: "a".repeat(5001) }).success,
    ).toBe(false);
    expect(wunschSchema.safeParse({ ...gut, art: "ready" }).success).toBe(false);
  });
});
