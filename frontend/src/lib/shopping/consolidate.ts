/**
 * Einkaufsliste: eine Zeile je Zutat, gespeichert je Quelle.
 *
 * In der Datenbank liegt je Zutat (Name und Einheit normalisiert) eine Zeile
 * pro Quelle: die eigenen Eintraege des Nutzers (meal_plan_entry_id NULL) und
 * je Wochenplan-Eintrag eine Zeile. So kann "Einkaufsliste aus Wochenplan"
 * seine eigenen Zeilen ersetzen, ohne Mengen doppelt zu zaehlen oder die
 * Eintraege des Nutzers anzufassen. Angezeigt wird je Zutat eine Zeile mit
 * der Summe aller Quellen.
 *
 * Die Normalisierung entspricht dem Unique-Index idx_shopping_list_unique_item:
 * lower(trim(...)) — PostgreSQLs trim() entfernt nur Leerzeichen.
 */

/** Trennzeichen im Schluessel; kommt in Namen und Einheiten nicht vor. */
const SEP = String.fromCharCode(0);

function normalizePart(value: string | null | undefined): string {
  return (value ?? "").replace(/^ +| +$/g, "").toLowerCase();
}

/** Schluessel einer Zutat, wie ihn der Unique-Index vergleicht. */
export function ingredientKey(
  name: string,
  unit: string | null | undefined,
): string {
  return normalizePart(name) + SEP + normalizePart(unit);
}

function toNumber(value: string | number | null | undefined): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Fuehrt eine bestehende und eine neue Menge zusammen: beide vorhanden →
 * Summe; nur die neue → die neue; sonst bleibt die bestehende.
 */
export function mergeAmount(
  existing: string | number | null | undefined,
  incoming: string | number | null | undefined,
): string | null {
  const a = toNumber(existing);
  const b = toNumber(incoming);
  if (a != null && b != null) return String(a + b);
  if (b != null) return String(b);
  return a != null ? String(a) : null;
}

export interface ShoppingRowLike {
  id: string;
  ingredientName: string;
  amount: string | null;
  unit: string | null;
  isChecked: boolean;
  aisleCategory: string | null;
  mealPlanEntryId?: string | null;
}

export interface ShoppingLine {
  /** Id der Zeile, die die Anzeige traegt (bevorzugt der eigene Eintrag). */
  id: string;
  /** Alle Datenbankzeilen dieser Zutat; Abhaken und Loeschen gelten fuer alle. */
  ids: string[];
  ingredientName: string;
  unit: string | null;
  /** Noch zu kaufende Menge; sind alle Zeilen abgehakt, die Gesamtmenge. */
  amount: number | null;
  isChecked: boolean;
  aisleCategory: string | null;
}

/** Fasst die Zeilen je Zutat zusammen; die Reihenfolge folgt der ersten Zeile. */
export function consolidateItems(rows: ShoppingRowLike[]): ShoppingLine[] {
  const groups = new Map<string, ShoppingRowLike[]>();
  for (const row of rows) {
    const key = ingredientKey(row.ingredientName, row.unit);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  return [...groups.values()].map((group) => {
    const primary = group.find((r) => !r.mealPlanEntryId) ?? group[0];
    const isChecked = group.every((r) => r.isChecked);
    const counted = isChecked ? group : group.filter((r) => !r.isChecked);
    let amount: number | null = null;
    for (const row of counted) {
      const n = toNumber(row.amount);
      if (n != null) amount = (amount ?? 0) + n;
    }
    return {
      id: primary.id,
      ids: group.map((r) => r.id),
      ingredientName: primary.ingredientName,
      unit: primary.unit,
      amount,
      isChecked,
      aisleCategory: primary.aisleCategory,
    };
  });
}

export interface PlanIngredient {
  entryId: string;
  name: string;
  amount: number | null;
  unit: string | null;
}

export interface PlanRow {
  mealPlanEntryId: string;
  ingredientName: string;
  amount: string | null;
  unit: string | null;
}

/**
 * Eine Zeile je Wochenplan-Eintrag und Zutat — auch wenn ein Rezept dieselbe
 * Zutat zweimal fuehrt (z. B. Butter fuer Teig und Fuellung).
 */
export function aggregatePlanRows(ingredients: PlanIngredient[]): PlanRow[] {
  const rows = new Map<string, PlanRow>();
  for (const ing of ingredients) {
    const key = ing.entryId + SEP + ingredientKey(ing.name, ing.unit);
    const existing = rows.get(key);
    if (existing) {
      existing.amount = mergeAmount(existing.amount, ing.amount);
    } else {
      rows.set(key, {
        mealPlanEntryId: ing.entryId,
        ingredientName: ing.name,
        amount: ing.amount != null ? String(ing.amount) : null,
        unit: ing.unit,
      });
    }
  }
  return [...rows.values()];
}
