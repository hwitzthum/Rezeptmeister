import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// Singleton für Dev-Hot-Reload
const globalForDb = globalThis as unknown as {
  pgClient: ReturnType<typeof postgres> | undefined;
  db: ReturnType<typeof drizzle> | undefined;
};

function getDb() {
  if (globalForDb.db) return globalForDb.db;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL ist nicht gesetzt. Bitte .env.local konfigurieren.",
    );
  }

  // Cache the client/db singleton on globalThis in ALL environments. Under
  // serverless (Vercel) globalThis persists across invocations on a warm
  // instance, so this lets connections be reused instead of opening a fresh
  // pool per invocation — which otherwise exhausts Postgres connections.
  // prepare: false — Pflicht am Supabase-Pooler (Supavisor, Port 6543,
  // Transaction-Modus). Mit benannten Prepared Statements landet ein Statement
  // auf einem Backend, das es nie gesehen hat ("prepared statement ... does not
  // exist"). postgres.js wiederholt den Aufruf dann — innerhalb einer
  // Transaktion antwortet Postgres auf das COMMIT mit ROLLBACK. Bis
  // postgres.js 3 blieb das still (Route meldet 201, Zeile existiert nie);
  // ab Version 4 schlägt die Transaktion mit TRANSACTION_ROLLED_BACK fehl.
  // max_pipeline: 1 — ebenfalls Pflicht am Pooler. Sind alle Verbindungen
  // belegt, schickt postgres.js 4 weitere Abfragen auf eine laufende
  // Verbindung; Supavisor vor 2.10 beantwortet sie nie. Das Dashboard hing so
  // nach dem Login bis zum 300-Sekunden-Timeout von Vercel.
  // query_timeout — verstummt eine Verbindung trotzdem, schlägt die Abfrage
  // nach 15 s fehl und der Pool verbindet neu, statt minutenlang zu warten.
  const client =
    globalForDb.pgClient ??
    postgres(url, {
      max: 10,
      idle_timeout: 30,
      connect_timeout: 10,
      prepare: false,
      max_pipeline: 1,
      query_timeout: 15,
    });
  globalForDb.pgClient = client;

  const instance = globalForDb.db ?? drizzle(client, { schema });
  globalForDb.db = instance;

  return instance;
}

// Lazily-initialised proxy: throws only when a query is actually executed
export const db = new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
  get(_target, prop) {
    return (getDb() as unknown as Record<string | symbol, unknown>)[prop];
  },
});

export type DB = ReturnType<typeof drizzle<typeof schema>>;
