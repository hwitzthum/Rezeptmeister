import { clearOfflineUserId } from "@/lib/offline/db";

/**
 * Haelt den Cache des Service Workers (`public/sw.js`) an die Sitzung gebunden.
 * Er speichert auch Antworten mit Benutzerdaten; ohne Loeschen saehe die
 * naechste Person am selben Geraet ohne Netz die Daten der vorherigen.
 */
async function postToServiceWorker(
  type: "CLEAR_USER_DATA" | "PRECACHE",
): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    registration?.active?.postMessage({ type });
  } catch {
    // Kein Service Worker (kein HTTPS, Privatmodus): dann gibt es auch keinen
    // Cache. Die Anmeldung darf daran nie scheitern.
  }
}

/**
 * Auf der Anmeldeseite: Daten der letzten Sitzung verwerfen. Offline
 * gespeicherte Rezepte bleiben in IndexedDB, aber ohne die gemerkte
 * Benutzer-ID zeigt `/offline` sie erst nach erneuter Anmeldung wieder an.
 */
export function clearCachedUserData(): void {
  clearOfflineUserId();
  void postToServiceWorker("CLEAR_USER_DATA");
}

/** Nach der Anmeldung: Offline-Seiten fuer diesen Benutzer vorhalten. */
export function precacheForUser(): void {
  void postToServiceWorker("PRECACHE");
}
