import { describe, it, expect, vi, beforeEach } from "vitest";

// Der Supabase-Pooler (Transaction-Modus) verträgt keine benannten Prepared
// Statements: Postgres antwortet in der abgebrochenen Transaktion auf das
// COMMIT mit ROLLBACK. postgres.js 3 meldete dann still Erfolg, ab Version 4
// schlägt jeder solche Schreibzugriff mit TRANSACTION_ROLLED_BACK fehl.
const postgresMock = vi.fn<(url: string, options: Record<string, unknown>) => object>(() => ({}));
vi.mock("postgres", () => ({ default: postgresMock }));
vi.mock("drizzle-orm/postgres-js", () => ({ drizzle: vi.fn(() => ({ query: {} })) }));

describe("db client", () => {
  beforeEach(() => {
    vi.resetModules();
    postgresMock.mockClear();
    const g = globalThis as { pgClient?: unknown; db?: unknown };
    delete g.pgClient;
    delete g.db;
    process.env.DATABASE_URL = "postgresql://u:p@localhost:5434/test";
  });

  it("öffnet die Verbindung ohne Prepared Statements (Pooler-kompatibel)", async () => {
    const { db } = await import("../index");
    // Der Proxy initialisiert erst beim ersten Zugriff.
    void (db as unknown as { query: unknown }).query;
    expect(postgresMock).toHaveBeenCalledTimes(1);
    expect(postgresMock.mock.calls[0][1].prepare).toBe(false);
  });

  it("begrenzt die Laufzeit jeder Abfrage, damit eine stumme Verbindung nicht ewig hängt", async () => {
    const { db } = await import("../index");
    void (db as unknown as { query: unknown }).query;
    expect(postgresMock.mock.calls[0][1].query_timeout).toBeGreaterThan(0);
  });
});
