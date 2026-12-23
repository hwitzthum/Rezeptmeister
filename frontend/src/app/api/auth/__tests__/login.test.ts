import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";

const findFirst = vi.fn();
const limit = vi.fn();

vi.mock("@/lib/db", () => ({ db: { query: { users: { findFirst } } } }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  checkRateLimitDistributed: limit,
}));
vi.mock("next-auth", () => ({
  default: () => ({ handlers: { GET: vi.fn(), POST: vi.fn() } }),
}));

describe("Login-Route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("liefert beim Rate Limit eine url, die signIn() auswerten kann", async () => {
    limit.mockResolvedValue({ allowed: false, remaining: 0, retryAfterMs: 5_000 });
    const { POST } = await import("../[...nextauth]/route");
    const res = await POST(
      new NextRequest("http://localhost:3001/api/auth/callback/credentials", {
        method: "POST",
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("5");
    // signIn({ redirect: false }) ruft new URL(data.url) auf; ohne url wirft es.
    const { url } = await res.json();
    expect(new URL(url).searchParams.get("error")).toBe("RateLimit");
  });

  it("meldet einen Datenbankausfall nicht als falsches Passwort", async () => {
    findFirst.mockRejectedValue(new Error("QUERY_TIMEOUT"));
    const { authConfig } = await import("@/auth");
    const provider = authConfig.providers[0] as unknown as {
      options: { authorize: (c: object) => Promise<unknown> };
    };
    await expect(
      provider.options.authorize({ email: "a@b.ch", password: "geheim" }),
    ).rejects.toThrow("QUERY_TIMEOUT");
  });

  it("rechnet bei unbekannter E-Mail einen vollen bcrypt-Vergleich", async () => {
    findFirst.mockResolvedValue(undefined);
    const compare = vi.spyOn(bcrypt, "compare");
    const { authConfig } = await import("@/auth");
    const provider = authConfig.providers[0] as unknown as {
      options: { authorize: (c: object) => Promise<unknown> };
    };
    await expect(
      provider.options.authorize({ email: "a@b.ch", password: "geheim" }),
    ).resolves.toBeNull();
    // Bei einer anderen Länge als 60 kehrt compare() ohne Berechnung zurück.
    const hash = compare.mock.calls[0][1];
    expect(hash).toHaveLength(60);
    expect(bcrypt.getRounds(hash)).toBe(12);
  });
});
