import { handlers } from "@/auth";
import { NextResponse, type NextRequest } from "next/server";
import {
  checkRateLimitDistributed,
  getClientIp,
  AUTH_LIMIT,
} from "@/lib/rate-limit";

// Rate-limit POST requests (login attempts) to prevent brute force attacks.
// Distributed (Redis) check is cross-instance on Vercel, in-memory fallback.
// GET requests (session checks, CSRF token) are not rate-limited.
const originalPOST = handlers.POST;

async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const key = `nextauth-post:${ip}`;

  const rl = await checkRateLimitDistributed(key, AUTH_LIMIT);
  if (!rl.allowed) {
    // signIn() im Browser liest den Fehlercode aus `url` (wie bei jeder
    // NextAuth-Antwort) und wirft, wenn das Feld fehlt.
    return NextResponse.json(
      {
        error: "Zu viele Anmeldeversuche. Bitte warten Sie einen Moment.",
        url: new URL("/auth/anmelden?error=RateLimit", request.nextUrl).href,
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.ceil((rl.retryAfterMs ?? 0) / 1_000)),
        },
      },
    );
  }
  return originalPOST(request);
}

export { POST };
export const GET = handlers.GET;
