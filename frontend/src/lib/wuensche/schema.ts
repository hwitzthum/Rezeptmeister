import { z } from "zod";

/**
 * Entfernt unsichtbare Zeichen (Steuer-, Bidi-, Tag-, Zero-Width-Zeichen) ausser
 * Zeilenumbruch und Tabulator. Wer ein Issue vor der Freigabe liest, sähe sie
 * nicht, ein Coding-Agent läse sie mit. Zusammengesetzte Emojis zerfallen dabei
 * in ihre Teile.
 */
function ohneUnsichtbares(text: string): string {
  return text.replace(
    /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Co}]/gu,
    (zeichen) => (zeichen === "\n" || zeichen === "\t" ? zeichen : ""),
  );
}

/** Eingabe des Wunschformulars — gilt im Formular und in der API-Route. */
export const wunschSchema = z.object({
  art: z.enum(["wunsch", "problem"]),
  titel: z
    .string()
    .overwrite(ohneUnsichtbares)
    .trim()
    .min(3, "Bitte einen Titel mit mindestens 3 Zeichen eingeben.")
    .max(100, "Der Titel darf höchstens 100 Zeichen lang sein."),
  text: z
    .string()
    .overwrite(ohneUnsichtbares)
    .trim()
    .min(1, "Bitte kurz beschreiben, worum es geht.")
    .max(5000, "Die Beschreibung darf höchstens 5000 Zeichen lang sein."),
});

export type WunschEingabe = z.infer<typeof wunschSchema>;
export type WunschArt = WunschEingabe["art"];
export type WunschStatus = "offen" | "umgesetzt" | "nicht_geplant";

export interface Wunsch {
  nummer: number;
  art: WunschArt;
  titel: string;
  status: WunschStatus;
  erstelltAm: string;
}
