import { describe, expect, it } from "vitest";
import { safeCallbackUrl } from "../callback-url";

describe("safeCallbackUrl", () => {
  it.each([
    "/",
    "/rezepte",
    "/rezepte/123?portionen=4&tab=notizen",
    "/rezepte#zutaten",
    "/teilen?url=https://example.com/rezept",
  ])("lässt den App-Pfad %j unverändert", (pfad) => {
    expect(safeCallbackUrl(pfad)).toBe(pfad);
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "/\\/evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "\\\\evil.example",
    "//",
    "",
    null,
    undefined,
  ])("ersetzt %j durch die Startseite", (ziel) => {
    expect(safeCallbackUrl(ziel)).toBe("/");
  });
});
