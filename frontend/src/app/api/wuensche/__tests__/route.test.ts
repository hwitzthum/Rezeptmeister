import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  checkRateLimitDistributed: vi.fn(),
}));

import { auth } from "@/auth";
import { checkRateLimitDistributed } from "@/lib/rate-limit";
import { GET, POST } from "../route";

const authMock = vi.mocked(auth);
const limitMock = vi.mocked(checkRateLimitDistributed);
const fetchMock = vi.fn();

const TOKEN = "test-token-nie-echt";
const EINGABE = { art: "wunsch", titel: "Vorratsliste", text: "Mit Datum." };

function post(body: unknown) {
  return new Request("http://localhost/api/wuensche", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
const get = () => new Request("http://localhost/api/wuensche");

function githubAntwort(body: unknown, status = 200) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

const ISSUE = {
  number: 120,
  title: "Wunsch: Vorratsliste",
  state: "open",
  state_reason: null,
  created_at: "2026-12-19T10:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("GITHUB_ISSUES_TOKEN", TOKEN);
  vi.spyOn(console, "error").mockImplementation(() => {});
  limitMock.mockResolvedValue({ allowed: true, remaining: 4 });
  // `as never`: siehe Begründung in shopping-list/__tests__/route.test.ts
  authMock.mockResolvedValue({
    user: {
      id: "user-1",
      role: "user",
      name: "Erika Muster",
      email: "erika@example.com",
    },
  } as never);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/wuensche", () => {
  it("legt das Issue an und gibt den Wunsch zurück", async () => {
    githubAntwort(ISSUE, 201);
    const res = await POST(post(EINGABE));

    expect(res.status).toBe(201);
    expect((await res.json()).wunsch).toMatchObject({
      nummer: 120,
      titel: "Vorratsliste",
      status: "offen",
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://api.github.com/repos/hwitzthum/Rezeptmeister/issues",
    );
    expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(init.body).labels).toEqual(["wunsch"]);
  });

  it("schickt weder Name noch E-Mail noch Benutzer-ID an GitHub", async () => {
    githubAntwort(ISSUE, 201);
    await POST(post(EINGABE));
    expect(fetchMock.mock.calls[0][1].body).not.toMatch(/Erika|erika@|user-1/);
  });

  it("begrenzt auf 5 Wünsche in 15 Minuten", async () => {
    limitMock.mockResolvedValue({
      allowed: false,
      remaining: 0,
      retryAfterMs: 61_000,
    });
    const res = await POST(post(EINGABE));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("61");
    expect(limitMock.mock.calls[0][1]).toEqual({ windowMs: 900_000, max: 5 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("verlangt eine Anmeldung", async () => {
    authMock.mockResolvedValue(null as never);
    expect((await POST(post(EINGABE))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("weist ungültige Eingaben ab, ohne GitHub aufzurufen", async () => {
    expect((await POST(post({ ...EINGABE, titel: "" }))).status).toBe(400);
    expect((await POST(post("{kaputt"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("meldet 503, wenn der Token fehlt", async () => {
    vi.stubEnv("GITHUB_ISSUES_TOKEN", "");
    expect((await POST(post(EINGABE))).status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("meldet 502 ohne GitHub-Details, wenn GitHub ablehnt oder ausfällt", async () => {
    githubAntwort({ message: "Bad credentials" }, 401);
    const abgelehnt = await POST(post(EINGABE));
    expect(abgelehnt.status).toBe(502);
    expect(JSON.stringify(await abgelehnt.json())).not.toContain("credentials");

    fetchMock.mockRejectedValue(new Error("timeout"));
    expect((await POST(post(EINGABE))).status).toBe(502);
  });
});

describe("GET /api/wuensche", () => {
  it("liefert Issues mit Label wunsch, aber keine Pull Requests", async () => {
    githubAntwort([ISSUE, { ...ISSUE, number: 121, pull_request: {} }]);
    const res = await GET(get());
    expect(res.status).toBe(200);
    const { wuensche } = await res.json();
    expect(wuensche.map((w: { nummer: number }) => w.nummer)).toEqual([120]);
    expect(fetchMock.mock.calls[0][0]).toContain("labels=wunsch&state=all");
  });

  it("verlangt eine Anmeldung", async () => {
    authMock.mockResolvedValue(null as never);
    expect((await GET(get())).status).toBe(401);
  });

  it("meldet 503 ohne Token und 502 bei GitHub-Fehlern", async () => {
    githubAntwort({}, 500);
    expect((await GET(get())).status).toBe(502);
    vi.stubEnv("GITHUB_ISSUES_TOKEN", "");
    expect((await GET(get())).status).toBe(503);
  });
});
