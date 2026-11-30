import { describe, it, expect } from "vitest";
import { AiRequestError, isApiKeyErrorCode, readAiError } from "../api-key-error";

const json = (body: unknown, status = 400) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("readAiError", () => {
  it("übernimmt Meldung und code aus dem Body", async () => {
    const err = await readAiError(
      json({ error: "Kein Gemini API-Schlüssel hinterlegt.", code: "no_api_key" }),
      "Fallback",
    );
    expect(err).toBeInstanceOf(AiRequestError);
    expect(err.message).toBe("Kein Gemini API-Schlüssel hinterlegt.");
    expect(err.code).toBe("no_api_key");
  });

  it("ohne code bleibt code undefined", async () => {
    const err = await readAiError(json({ error: "Zu viele Anfragen." }, 429), "Fallback");
    expect(err.message).toBe("Zu viele Anfragen.");
    expect(err.code).toBeUndefined();
  });

  it("ohne JSON-Body greift der Fallback", async () => {
    const err = await readAiError(new Response("Bad Gateway", { status: 502 }), "Fallback");
    expect(err.message).toBe("Fallback");
    expect(err.code).toBeUndefined();
  });

  it("ignoriert Felder, die keine Strings sind", async () => {
    const err = await readAiError(json({ error: { x: 1 }, code: 42 }), "Fallback");
    expect(err.message).toBe("Fallback");
    expect(err.code).toBeUndefined();
  });
});

describe("isApiKeyErrorCode", () => {
  it.each(["no_api_key", "api_key_unreadable", "invalid_key"])("%s → true", (code) => {
    expect(isApiKeyErrorCode(code)).toBe(true);
  });

  it.each(["quota", "", undefined])("%s → false", (code) => {
    expect(isApiKeyErrorCode(code)).toBe(false);
  });
});
