import { describe, it, expect } from "vitest";
import {
  aggregatePlanRows,
  consolidateItems,
  ingredientKey,
  mergeAmount,
  type ShoppingRowLike,
} from "../consolidate";

function row(partial: Partial<ShoppingRowLike> & { id: string }): ShoppingRowLike {
  return {
    ingredientName: "Mehl",
    amount: null,
    unit: "g",
    isChecked: false,
    aisleCategory: "Backwaren",
    mealPlanEntryId: null,
    ...partial,
  };
}

describe("ingredientKey", () => {
  it("normalisiert wie der Unique-Index: Gross/Klein und Leerzeichen am Rand", () => {
    expect(ingredientKey("  Mehl ", "G")).toBe(ingredientKey("mehl", "g"));
  });

  it("unterscheidet Einheiten und behandelt fehlende Einheit wie leer", () => {
    expect(ingredientKey("Milch", "dl")).not.toBe(ingredientKey("Milch", "l"));
    expect(ingredientKey("Salz", null)).toBe(ingredientKey("Salz", ""));
  });

  it("entfernt wie PostgreSQLs trim() nur Leerzeichen, keine Tabulatoren", () => {
    expect(ingredientKey("Salz\t", null)).not.toBe(ingredientKey("Salz", null));
  });
});

describe("mergeAmount", () => {
  it("summiert zwei Mengen", () => {
    expect(mergeAmount("250.000", 300)).toBe("550");
  });

  it("uebernimmt die neue Menge, wenn bisher keine da war", () => {
    expect(mergeAmount(null, "2")).toBe("2");
  });

  it("behaelt die bestehende Menge, wenn keine neue kommt", () => {
    expect(mergeAmount("3", null)).toBe("3");
    expect(mergeAmount(null, undefined)).toBeNull();
  });
});

describe("consolidateItems", () => {
  it("fasst eigene und Wochenplan-Zeilen derselben Zutat zu einer Zeile zusammen", () => {
    const lines = consolidateItems([
      row({ id: "plan", amount: "300", mealPlanEntryId: "e1" }),
      row({ id: "own", amount: "250", ingredientName: "mehl " }),
      row({ id: "eier", ingredientName: "Eier", unit: "Stk.", amount: "3" }),
    ]);
    expect(lines).toHaveLength(2);
    const mehl = lines[0];
    expect(mehl.ids).toEqual(["plan", "own"]);
    expect(mehl.id).toBe("own"); // der eigene Eintrag traegt die Zeile
    expect(mehl.ingredientName).toBe("mehl ");
    expect(mehl.amount).toBe(550);
  });

  it("zeigt bei teilweise abgehakter Zutat die noch zu kaufende Menge", () => {
    const [line] = consolidateItems([
      row({ id: "a", amount: "2", isChecked: true }),
      row({ id: "b", amount: "4", mealPlanEntryId: "e1" }),
    ]);
    expect(line.isChecked).toBe(false);
    expect(line.amount).toBe(4);
  });

  it("gilt als abgehakt, wenn alle Zeilen abgehakt sind, und zeigt dann die Gesamtmenge", () => {
    const [line] = consolidateItems([
      row({ id: "a", amount: "2", isChecked: true }),
      row({ id: "b", amount: "4", isChecked: true, mealPlanEntryId: "e1" }),
    ]);
    expect(line.isChecked).toBe(true);
    expect(line.amount).toBe(6);
  });

  it("hat keine Menge, wenn keine Zeile eine Menge traegt", () => {
    const [line] = consolidateItems([
      row({ id: "a", ingredientName: "Salz", unit: null }),
    ]);
    expect(line.amount).toBeNull();
  });
});

describe("aggregatePlanRows", () => {
  it("fasst dieselbe Zutat innerhalb eines Eintrags zusammen, nicht ueber Eintraege hinweg", () => {
    const rows = aggregatePlanRows([
      { entryId: "e1", name: "Butter", amount: 100, unit: "g" },
      { entryId: "e1", name: "butter", amount: 50, unit: "g" },
      { entryId: "e2", name: "Butter", amount: 20, unit: "g" },
      { entryId: "e2", name: "Salz", amount: null, unit: null },
    ]);
    expect(rows).toEqual([
      { mealPlanEntryId: "e1", ingredientName: "Butter", amount: "150", unit: "g" },
      { mealPlanEntryId: "e2", ingredientName: "Butter", amount: "20", unit: "g" },
      { mealPlanEntryId: "e2", ingredientName: "Salz", amount: null, unit: null },
    ]);
  });
});
