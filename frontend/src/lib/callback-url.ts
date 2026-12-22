/** Platzhalter-Origin zum Auflösen relativer Pfade; wird nie aufgerufen. */
const BASE = "http://callback.invalid";

/**
 * Lässt für die Weiterleitung nach dem Login nur Pfade der eigenen App zu.
 *
 * Eine Prüfung auf "/" bzw. "//" am Anfang genügt nicht: Browser lesen "\" wie
 * "/" und entfernen Tabs und Zeilenumbrüche. "/\evil.com" führt deshalb auf
 * einen fremden Host. Darum entscheidet derselbe URL-Parser wie im Browser.
 */
export function safeCallbackUrl(raw: string | null | undefined): string {
  if (!raw?.startsWith("/")) return "/";

  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return "/";
  }

  // "/.//evil.com" bleibt auf der eigenen Origin, ergibt aber den Pfad
  // "//evil.com" — als Weiterleitungsziel wäre das wieder ein fremder Host.
  if (url.origin !== BASE || url.pathname.startsWith("//")) return "/";

  return url.pathname + url.search + url.hash;
}
