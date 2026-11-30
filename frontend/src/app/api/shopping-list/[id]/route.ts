import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { shoppingListItems } from "@/lib/db/schema";
import { and, eq, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { checkRateLimitDistributed, getClientIp } from "@/lib/rate-limit";
import { lockShoppingList, sameIngredient } from "@/lib/shopping/list-write";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const updateItemSchema = z.object({
  ingredientName: z.string().min(1).max(255).optional(),
  amount: z.number().nullable().optional(),
  unit: z.string().nullable().optional(),
  isChecked: z.boolean().optional(),
  aisleCategory: z.string().nullable().optional(),
});

// -- PUT /api/shopping-list/[id] -------------------------------------------

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimitDistributed(`shopping-update:${ip}`);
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

  const parsed = updateItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validierungsfehler.", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const updates: Partial<typeof shoppingListItems.$inferInsert> = {};
  const data = parsed.data;

  if (data.ingredientName !== undefined) updates.ingredientName = data.ingredientName;
  if (data.amount !== undefined) updates.amount = data.amount != null ? String(data.amount) : null;
  if (data.unit !== undefined) updates.unit = data.unit;
  if (data.isChecked !== undefined) updates.isChecked = data.isChecked;
  if (data.aisleCategory !== undefined) updates.aisleCategory = data.aisleCategory;

  const userId = session.user.id;
  try {
    const outcome = await db.transaction(async (tx) => {
      await lockShoppingList(tx, userId);
      const [current] = await tx
        .select()
        .from(shoppingListItems)
        .where(
          and(eq(shoppingListItems.id, id), eq(shoppingListItems.userId, userId)),
        )
        .limit(1);
      if (!current) return { status: "missing" as const };

      // Umbenennen auf eine Zutat, die aus derselben Quelle schon auf der
      // Liste steht, wuerde zwei Zeilen fuer dieselbe Zutat erzeugen.
      if (data.ingredientName !== undefined || data.unit !== undefined) {
        const name = updates.ingredientName ?? current.ingredientName;
        const unit = data.unit !== undefined ? data.unit : current.unit;
        const [clash] = await tx
          .select({ id: shoppingListItems.id })
          .from(shoppingListItems)
          .where(
            and(
              eq(shoppingListItems.userId, userId),
              ne(shoppingListItems.id, id),
              current.mealPlanEntryId
                ? eq(shoppingListItems.mealPlanEntryId, current.mealPlanEntryId)
                : isNull(shoppingListItems.mealPlanEntryId),
              sameIngredient(name, unit),
            ),
          )
          .limit(1);
        if (clash) return { status: "clash" as const, name };
      }

      const [updated] = await tx
        .update(shoppingListItems)
        .set(updates)
        .where(eq(shoppingListItems.id, id))
        .returning();
      return { status: "ok" as const, updated };
    });

    if (outcome.status === "missing") {
      return NextResponse.json({ error: "Eintrag nicht gefunden." }, { status: 404 });
    }
    if (outcome.status === "clash") {
      return NextResponse.json(
        { error: `«${outcome.name}» steht bereits auf der Einkaufsliste.` },
        { status: 409 },
      );
    }

    return NextResponse.json(outcome.updated);
  } catch (err) {
    console.error("Fehler beim Aktualisieren des Einkaufslisten-Eintrags:", err);
    return NextResponse.json({ error: "Interner Serverfehler." }, { status: 500 });
  }
}

// -- DELETE /api/shopping-list/[id] ----------------------------------------

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "Ungültige ID." }, { status: 400 });
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimitDistributed(`shopping-delete:${ip}`);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Zu viele Anfragen." }, { status: 429 });
  }

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  try {
    const [deleted] = await db
      .delete(shoppingListItems)
      .where(
        and(
          eq(shoppingListItems.id, id),
          eq(shoppingListItems.userId, session.user.id),
        ),
      )
      .returning();

    if (!deleted) {
      return NextResponse.json({ error: "Eintrag nicht gefunden." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Fehler beim Löschen des Einkaufslisten-Eintrags:", err);
    return NextResponse.json({ error: "Interner Serverfehler." }, { status: 500 });
  }
}
