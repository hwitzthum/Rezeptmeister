/**
 * Schreibzugriffe auf die Einkaufsliste (nur Server).
 *
 * Jede schreibende Route sperrt zuerst die Liste des Nutzers
 * (lockShoppingList) und prueft dann selbst, ob die Zutat schon da ist. So
 * entstehen auch ohne Unique-Index keine Duplikate, und mit dem Index
 * (idx_shopping_list_unique_item) gibt es keine Konflikte, die als 500 enden.
 * Herleitung der Datenhaltung: lib/shopping/consolidate.ts.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { db } from "@/lib/db";
import { shoppingListItems } from "@/lib/db/schema";
import { getAisleCategory } from "@/lib/shopping/aisle-categories";
import { mergeAmount } from "@/lib/shopping/consolidate";

export type ShoppingTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type ShoppingRow = typeof shoppingListItems.$inferSelect;

/** Serialisiert alle Schreibzugriffe auf die Liste eines Nutzers bis zum Ende der Transaktion. */
export async function lockShoppingList(
  tx: ShoppingTx,
  userId: string,
): Promise<void> {
  const lockKey = "shopping-list:" + userId;
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 0))`,
  );
}

/** Gleiche Zutat im Sinne des Unique-Index (Name und Einheit normalisiert). */
export function sameIngredient(name: string, unit: string | null | undefined) {
  return and(
    sql`lower(trim(${shoppingListItems.ingredientName})) = lower(trim(${name}::text))`,
    sql`lower(trim(coalesce(${shoppingListItems.unit}, ''))) = lower(trim(${unit ?? ""}::text))`,
  );
}

export interface UserItemInput {
  ingredientName: string;
  amount?: string | number | null;
  unit?: string | null;
  recipeId?: string | null;
  aisleCategory?: string | null;
}

/**
 * Fuegt eine Zutat zu den eigenen Eintraegen hinzu. Steht sie dort schon,
 * werden die Mengen zusammengefuehrt und der Eintrag wieder offen gesetzt:
 * wer sie erneut hinzufuegt, braucht sie wieder. Aufrufer muessen vorher
 * lockShoppingList() in derselben Transaktion aufrufen.
 */
export async function addUserItem(
  tx: ShoppingTx,
  userId: string,
  input: UserItemInput,
): Promise<{ row: ShoppingRow; merged: boolean }> {
  const [existing] = await tx
    .select()
    .from(shoppingListItems)
    .where(
      and(
        eq(shoppingListItems.userId, userId),
        isNull(shoppingListItems.mealPlanEntryId),
        sameIngredient(input.ingredientName, input.unit),
      ),
    )
    .limit(1);

  if (existing) {
    const [row] = await tx
      .update(shoppingListItems)
      .set({
        amount: mergeAmount(existing.amount, input.amount),
        isChecked: false,
      })
      .where(eq(shoppingListItems.id, existing.id))
      .returning();
    return { row, merged: true };
  }

  const [row] = await tx
    .insert(shoppingListItems)
    .values({
      userId,
      ingredientName: input.ingredientName,
      amount: input.amount != null ? String(input.amount) : null,
      unit: input.unit ?? null,
      recipeId: input.recipeId ?? null,
      aisleCategory:
        input.aisleCategory ?? getAisleCategory(input.ingredientName),
    })
    .returning();
  return { row, merged: false };
}
