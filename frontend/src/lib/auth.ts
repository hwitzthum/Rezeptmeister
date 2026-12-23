/** Typed role constants — use these instead of raw string literals. */
export const USER_ROLE = {
  admin: "admin",
  user: "user",
} as const;

/**
 * Vergleichs-Hash für Logins mit unbekannter E-Mail. Muss ein gültiger
 * bcrypt-Hash (60 Zeichen) mit demselben Kostenfaktor wie bei der Registrierung
 * sein: bei falscher Länge bricht bcrypt.compare() sofort ab, und die
 * Antwortzeit verrät, welche E-Mails registriert sind. Hash eines verworfenen
 * Zufallswerts.
 */
export const DUMMY_PASSWORD_HASH =
  "$2b$12$IbwTZjMP9GFvoCez2sE7tuk7k9Ud.gzQT3kDwjn9cAP/P5p/.kaW6";
