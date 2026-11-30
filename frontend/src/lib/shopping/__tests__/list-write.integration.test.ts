/**
 * Schreibpfad der Einkaufsliste gegen eine echte PostgreSQL-Instanz:
 * Zusammenfuehren, Sperre gegen gleichzeitige Anfragen, Unique-Index je Quelle
 * und CASCADE beim Loeschen eines Wochenplan-Eintrags.
 * Ohne erreichbare Datenbank ueberspringt die Datei sich selbst.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

function loadDatabaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const envFile = readFileSync(
      path.resolve(__dirname, "../../../../.env.local"),
      "utf8",
    );
    const match = envFile.match(/^DATABASE_URL=(.*)$/m);
    return match?.[1].trim().replace(/^["']|["']$/g, "");
  } catch {
    return undefined;
  }
}

const databaseUrl = loadDatabaseUrl();

async function datenbankErreichbar(): Promise<boolean> {
  if (!databaseUrl) return false;
  try {
    const { default: postgres } = await import("postgres");
    const probe = postgres(databaseUrl, { max: 1, connect_timeout: 3 });
    await probe`SELECT 1`;
    await probe.end();
    return true;
  } catch {
    return false;
  }
}

const erreichbar = await datenbankErreichbar();

describe.skipIf(!erreichbar)("Einkaufsliste: Schreibpfad gegen echte Datenbank", () => {
  const userId = randomUUID();
  const suffix = randomUUID().slice(0, 8);

  let db: typeof import("@/lib/db").db;
  let schema: typeof import("@/lib/db/schema");
  let writes: typeof import("../list-write");
  let drizzle: typeof import("drizzle-orm");
  let entryId: string;

  async function rowsFor(name: string) {
    return db
      .select()
      .from(schema.shoppingListItems)
      .where(
        drizzle.and(
          drizzle.eq(schema.shoppingListItems.userId, userId),
          drizzle.eq(schema.shoppingListItems.ingredientName, name),
        ),
      );
  }

  function add(name: string, amount: number | null, unit = "g") {
    return db.transaction(async (tx) => {
      await writes.lockShoppingList(tx, userId);
      return writes.addUserItem(tx, userId, { ingredientName: name, amount, unit });
    });
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    ({ db } = await import("@/lib/db"));
    schema = await import("@/lib/db/schema");
    writes = await import("../list-write");
    drizzle = await import("drizzle-orm");

    await db.insert(schema.users).values({
      id: userId,
      email: `shopping-${suffix}@test.local`,
      passwordHash: "x",
      status: "approved",
    });
    const [recipe] = await db
      .insert(schema.recipes)
      .values({ userId, title: `Zopf ${suffix}`, instructions: "Backen.", servings: 4 })
      .returning({ id: schema.recipes.id });
    const [entry] = await db
      .insert(schema.mealPlans)
      .values({ userId, recipeId: recipe.id, date: "2031-03-03", mealType: "abendessen" })
      .returning({ id: schema.mealPlans.id });
    entryId = entry.id;
  });

  afterAll(async () => {
    if (db) {
      await db.delete(schema.users).where(drizzle.eq(schema.users.id, userId));
    }
  });

  it("legt eine Zutat an und fuehrt sie beim zweiten Mal zusammen", async () => {
    const name = `Mehl-${suffix}`;
    const first = await add(name, 250);
    expect(first.merged).toBe(false);

    await db
      .update(schema.shoppingListItems)
      .set({ isChecked: true })
      .where(drizzle.eq(schema.shoppingListItems.id, first.row.id));

    const second = await add(`  ${name.toUpperCase()} `, 300, "G");
    expect(second.merged).toBe(true);
    expect(second.row.id).toBe(first.row.id);
    expect(parseFloat(second.row.amount!)).toBe(550);
    expect(second.row.isChecked).toBe(false); // wieder gebraucht → offen

    expect(await rowsFor(name)).toHaveLength(1);
  });

  it("fuehrt eigene Eintraege nie mit Wochenplan-Zeilen zusammen", async () => {
    const name = `Butter-${suffix}`;
    await db.insert(schema.shoppingListItems).values({
      userId,
      ingredientName: name,
      amount: "100",
      unit: "g",
      mealPlanEntryId: entryId,
    });

    const result = await add(name, 50);
    expect(result.merged).toBe(false);
    const rows = await rowsFor(name);
    expect(rows).toHaveLength(2);
    expect(rows.filter((r) => r.mealPlanEntryId === null)).toHaveLength(1);
  });

  it("legt bei gleichzeitigen Anfragen genau eine Zeile an", async () => {
    const name = `Eier-${suffix}`;
    const results = await Promise.all(
      Array.from({ length: 10 }, () => add(name, 1, "Stk.")),
    );
    expect(results.filter((r) => !r.merged)).toHaveLength(1);
    const rows = await rowsFor(name);
    expect(rows).toHaveLength(1);
    expect(parseFloat(rows[0].amount!)).toBe(10);
  });

  it("der Unique-Index verhindert eine zweite eigene Zeile derselben Zutat", async () => {
    const name = `Salz-${suffix}`;
    await add(name, null, "Prise");
    await expect(
      db.insert(schema.shoppingListItems).values({
        userId,
        ingredientName: ` ${name.toLowerCase()}`,
        unit: "prise",
      }),
    ).rejects.toMatchObject({ cause: { code: "23505" } });
  });

  it("entfernt die Zeilen eines geloeschten Wochenplan-Eintrags (CASCADE)", async () => {
    const name = `Hefe-${suffix}`;
    const [recipe] = await db
      .insert(schema.recipes)
      .values({ userId, title: `Brot ${suffix}`, instructions: "Backen.", servings: 2 })
      .returning({ id: schema.recipes.id });
    const [entry] = await db
      .insert(schema.mealPlans)
      .values({ userId, recipeId: recipe.id, date: "2031-03-04", mealType: "mittagessen" })
      .returning({ id: schema.mealPlans.id });
    await db.insert(schema.shoppingListItems).values({
      userId,
      ingredientName: name,
      amount: "20",
      unit: "g",
      mealPlanEntryId: entry.id,
    });
    await add(name, 5);

    await db.delete(schema.mealPlans).where(drizzle.eq(schema.mealPlans.id, entry.id));

    const rows = await rowsFor(name);
    expect(rows).toHaveLength(1);
    expect(rows[0].mealPlanEntryId).toBeNull();
    expect(parseFloat(rows[0].amount!)).toBe(5);
  });
});
