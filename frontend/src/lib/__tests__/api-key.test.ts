import { describe, it, expect, vi, beforeEach } from "vitest";

const findFirstMock = vi.fn();
const decryptMock = vi.fn();

vi.mock("@/lib/db", () => ({
  db: {
    query: {
      users: { findFirst: (...args: unknown[]) => findFirstMock(...args) },
    },
  },
}));

vi.mock("@/lib/crypto", () => ({
  decrypt: (...args: unknown[]) => decryptMock(...args),
}));

import { resolveGeminiKey } from "../api-key";

describe("resolveGeminiKey", () => {
  beforeEach(() => {
    findFirstMock.mockReset();
    decryptMock.mockReset();
  });

  it("liefert den entschlüsselten Schlüssel", async () => {
    findFirstMock.mockResolvedValue({ apiKeyEncrypted: "enc", apiProvider: "gemini" });
    decryptMock.mockReturnValue("AIza-klartext");

    await expect(resolveGeminiKey("user-1")).resolves.toEqual({
      ok: true,
      key: "AIza-klartext",
    });
  });

  it.each([
    ["kein Schlüssel gespeichert", { apiKeyEncrypted: null, apiProvider: null }],
    ["anderer Anbieter", { apiKeyEncrypted: "enc", apiProvider: "openai" }],
    ["Benutzer nicht gefunden", undefined],
  ])("%s → 400 mit code no_api_key", async (_label, row) => {
    findFirstMock.mockResolvedValue(row);

    const result = await resolveGeminiKey("user-1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(400);
    const body = (await result.response.json()) as { error: string; code: string };
    expect(body.code).toBe("no_api_key");
    expect(body.error).toMatch(/Einstellungen/);
  });

  it("nicht entschlüsselbarer Schlüssel → 500 mit code api_key_unreadable", async () => {
    findFirstMock.mockResolvedValue({ apiKeyEncrypted: "alt", apiProvider: "gemini" });
    decryptMock.mockImplementation(() => {
      throw new Error("Unsupported state or unable to authenticate data");
    });

    const result = await resolveGeminiKey("user-1");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.response.status).toBe(500);
    const body = (await result.response.json()) as { error: string; code: string };
    expect(body.code).toBe("api_key_unreadable");
    expect(body.error).toMatch(/neu eintragen/);
  });
});
