import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { shoppingListItems } from "@/lib/db/schema";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rate-limit";
import { recipeOwnerCondition } from "@/lib/db/helpers";
import { addUserItem, lockShoppingList } from "@/lib/shopping/list-write";

const addItemSchema = z.object({
  ingredientName: z.string().min(1).max(255),
  amount: z.number().nullable().optional(),
  unit: z.string().nullable().optional(),
  recipeId: z.string().uuid().nullable().optional(),
  aisleCategory: z.string().nullable().optional(),
});

// -- GET /api/shopping-list ------------------------------------------------

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const rl = await checkRateLimitDistributed(`shopping-get:${ip}`);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Zu viele Anfragen." }, { status: 429 });
  }

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  const items = await db.query.shoppingListItems.findMany({
    where: eq(shoppingListItems.userId, session.user.id),
    orderBy: [asc(shoppingListItems.aisleCategory), asc(shoppingListItems.sortOrder)],
  });

  return NextResponse.json({ items });
}

// -- POST /api/shopping-list -----------------------------------------------

export async function POST(request: Request) {
  const ip = getClientIp(request);
  const rl = await checkRateLimitDistributed(`shopping-create:${ip}`);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Zu viele Anfragen." }, { status: 429 });
  }

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ungültiger JSON-Body." }, { status: 400 });
  }

  const parsed = addItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validierungsfehler.", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { ingredientName, amount, unit, recipeId, aisleCategory } = parsed.data;

  // If a recipeId is supplied, it must belong to the requesting user (or the
  // caller must be an admin) — otherwise an arbitrary recipe UUID could be
  // attached to a shopping-list item without authorization, and the insert's
  // success/failure would leak whether that UUID exists in the DB at all.
  if (recipeId) {
    const recipe = await db.query.recipes.findFirst({
      where: recipeOwnerCondition(recipeId, session.user.id, session.user.role),
      columns: { id: true },
    });
    if (!recipe) {
      return NextResponse.json({ error: "Rezept nicht gefunden." }, { status: 404 });
    }
  }

  const userId = session.user.id;
  try {
    // Steht die Zutat schon auf der Liste, wird sie zusammengefuehrt (200);
    // sonst neu angelegt (201). Die Antwort ist in beiden Faellen die Zeile.
    const { row, merged } = await db.transaction(async (tx) => {
      await lockShoppingList(tx, userId);
      return addUserItem(tx, userId, {
        ingredientName,
        amount,
        unit,
        recipeId,
        aisleCategory,
      });
    });

    return NextResponse.json(row, { status: merged ? 200 : 201 });
  } catch (err) {
    console.error("Fehler beim Erstellen des Einkaufslisten-Eintrags:", err);
    return NextResponse.json({ error: "Interner Serverfehler." }, { status: 500 });
  }
}
