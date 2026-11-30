import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { decrypt } from "@/lib/crypto";

export type GeminiKeyResult =
  | { ok: true; key: string }
  | { ok: false; response: NextResponse };

/**
 * Lädt den Gemini API-Schlüssel des Benutzers aus der DB und entschlüsselt ihn.
 * Gibt bei Fehler eine fertige NextResponse zurück (400 oder 500). Der `code`
 * im Body lässt die Oberfläche erkennen, dass die Nutzerin den Schlüssel in den
 * Einstellungen beheben kann (siehe `lib/ai/api-key-error.ts`).
 */
export async function resolveGeminiKey(
  userId: string,
): Promise<GeminiKeyResult> {
  const userRecord = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { apiKeyEncrypted: true, apiProvider: true },
  });

  if (!userRecord?.apiKeyEncrypted || userRecord.apiProvider !== "gemini") {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Kein Gemini API-Schlüssel hinterlegt. Bitte in den Einstellungen einen Gemini API-Schlüssel eingeben.",
          code: "no_api_key",
        },
        { status: 400 },
      ),
    };
  }

  try {
    const key = decrypt(userRecord.apiKeyEncrypted);
    return { ok: true, key };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Der gespeicherte API-Schlüssel kann nicht mehr gelesen werden. Bitte in den Einstellungen neu eintragen.",
          code: "api_key_unreadable",
        },
        { status: 500 },
      ),
    };
  }
}
