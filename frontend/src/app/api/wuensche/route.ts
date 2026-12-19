import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import {
  checkRateLimitDistributed,
  getClientIp,
  WUNSCH_LIMIT,
  type RateLimitResult,
} from "@/lib/rate-limit";
import {
  erstelleWunsch,
  issuesToken,
  ladeWuensche,
} from "@/lib/wuensche/github";
import { wunschSchema } from "@/lib/wuensche/schema";

function zuVieleAnfragen(error: string, rl: RateLimitResult) {
  return NextResponse.json(
    { error },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.ceil((rl.retryAfterMs ?? 0) / 1_000)),
      },
    },
  );
}

function nichtEingerichtet() {
  console.error("[wuensche] GITHUB_ISSUES_TOKEN ist nicht gesetzt.");
  return NextResponse.json(
    { error: "Wünsche können zurzeit nicht übermittelt werden." },
    { status: 503 },
  );
}

// ── GET /api/wuensche ─────────────────────────────────────────────────────────

export async function GET(request: Request) {
  const rl = await checkRateLimitDistributed(
    `wuensche-get:${getClientIp(request)}`,
  );
  if (!rl.allowed) return zuVieleAnfragen("Zu viele Anfragen.", rl);

  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });
  }

  const token = issuesToken();
  if (!token) return nichtEingerichtet();

  try {
    return NextResponse.json({ wuensche: await ladeWuensche(token) });
  } catch (err) {
    console.error("[wuensche] Laden fehlgeschlagen:", err);
    return NextResponse.json(
      { error: "Die Wünsche konnten nicht geladen werden." },
      { status: 502 },
    );
  }
}

// ── POST /api/wuensche ────────────────────────────────────────────────────────

export async function POST(request: Request) {
  const rl = await checkRateLimitDistributed(
    `wuensche-create:${getClientIp(request)}`,
    WUNSCH_LIMIT,
  );
  if (!rl.allowed) {
    return zuVieleAnfragen(
      "Sie haben gerade mehrere Wünsche gesendet. Bitte warten Sie einige Minuten.",
      rl,
    );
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

  const parsed = wunschSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validierungsfehler.", details: z.flattenError(parsed.error) },
      { status: 400 },
    );
  }

  const token = issuesToken();
  if (!token) return nichtEingerichtet();

  try {
    const wunsch = await erstelleWunsch(
      token,
      parsed.data,
      request.headers.get("user-agent"),
    );
    return NextResponse.json({ wunsch }, { status: 201 });
  } catch (err) {
    console.error("[wuensche] Erstellen fehlgeschlagen:", err);
    return NextResponse.json(
      {
        error:
          "Der Wunsch konnte nicht gesendet werden. Bitte versuchen Sie es später erneut.",
      },
      { status: 502 },
    );
  }
}
