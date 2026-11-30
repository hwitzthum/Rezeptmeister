import Link from "next/link";
import toast from "react-hot-toast";
import { AiRequestError, isApiKeyErrorCode } from "@/lib/ai/api-key-error";

/**
 * Fehlermeldung einer KI-Funktion. Liegt es am Schlüssel, folgt ein Link zu den
 * Einstellungen, damit die Nutzerin den Weg dorthin nicht suchen muss.
 */
export function AiErrorMessage({
  message,
  code,
}: {
  message: string;
  code?: string;
}) {
  return (
    <span>
      {message}
      {isApiKeyErrorCode(code) && (
        <>
          {" "}
          <Link
            href="/einstellungen"
            data-testid="api-key-einstellungen-link"
            className="underline font-medium whitespace-nowrap"
          >
            Zu den Einstellungen →
          </Link>
        </>
      )}
    </span>
  );
}

/** Zeigt einen Fehler aus einer KI-Route als Toast, bei Schlüsselfehlern mit Link. */
export function toastAiError(err: unknown, fallback: string) {
  const message = err instanceof Error ? err.message : fallback;
  const code = err instanceof AiRequestError ? err.code : undefined;
  toast.error(<AiErrorMessage message={message} code={code} />);
}
