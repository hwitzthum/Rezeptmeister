/**
 * Fehler aus den KI-Routen, die die Nutzerin selbst beheben kann, indem sie
 * ihren Gemini-Schlüssel in den Einstellungen einträgt oder ersetzt.
 *
 * - `no_api_key`: kein Schlüssel gespeichert (`lib/api-key.ts`)
 * - `api_key_unreadable`: gespeicherter Schlüssel nicht entschlüsselbar,
 *   z. B. nach einem Wechsel von ENCRYPTION_KEY (`lib/api-key.ts`)
 * - `invalid_key`: Google lehnt den Schlüssel ab (`map_gemini_error` im Backend)
 */
export const API_KEY_ERROR_CODES = [
  "no_api_key",
  "api_key_unreadable",
  "invalid_key",
] as const;

/** Fehler einer KI-Route, mit dem maschinenlesbaren `code` aus dem Body. */
export class AiRequestError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "AiRequestError";
    this.code = code;
  }
}

/** Liest `{ error, code }` aus einer Fehlerantwort; `fallback` ohne JSON-Body. */
export async function readAiError(
  res: Response,
  fallback: string,
): Promise<AiRequestError> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: unknown;
    code?: unknown;
  };
  return new AiRequestError(
    typeof body.error === "string" ? body.error : fallback,
    typeof body.code === "string" ? body.code : undefined,
  );
}

/** true, wenn der Code auf einen fehlenden oder unbrauchbaren Schlüssel zeigt. */
export function isApiKeyErrorCode(code: string | undefined): boolean {
  return (API_KEY_ERROR_CODES as readonly string[]).includes(code ?? "");
}
