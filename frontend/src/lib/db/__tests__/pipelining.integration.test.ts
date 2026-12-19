/**
 * Der Supabase-Pooler (Supavisor vor 2.10, Transaction-Modus) beantwortet
 * gepipelinete Abfragen nie: Das Dashboard hing nach dem Login bis zum
 * 300-Sekunden-Timeout. Ein Proxy vor der echten Datenbank zählt deshalb
 * Nachrichten, die eintreffen, bevor die vorige Abfrage abgeschlossen ist.
 * Ohne erreichbare Datenbank überspringt die Datei sich selbst.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { sql } from "drizzle-orm";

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

const SYNC = "S".charCodeAt(0);
const READY_FOR_QUERY = "Z".charCodeAt(0);

/** Zerlegt den Datenstrom in Protokollnachrichten und meldet deren Typ. */
function nachrichten(
  onType: (type: number) => void,
  mitStartup: boolean,
): (chunk: Buffer) => void {
  let rest: Buffer = Buffer.alloc(0);
  let startup = mitStartup;
  return (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    for (;;) {
      // Die Startup-Nachricht hat als einzige kein Typ-Byte.
      const kopf = startup ? 0 : 1;
      if (rest.length < kopf + 4) return;
      const laenge = kopf + rest.readInt32BE(kopf);
      if (rest.length < laenge) return;
      if (!startup) onType(rest[0]);
      startup = false;
      rest = rest.subarray(laenge);
    }
  };
}

describe.skipIf(!erreichbar)("DB-Client am Transaction-Pooler", () => {
  let proxy: net.Server;
  let gepipelinet = 0;
  const urspruenglich = process.env.DATABASE_URL;

  beforeAll(async () => {
    const ziel = new URL(databaseUrl!);
    const dbPort = Number(ziel.port || 5432);
    const dbHost = ziel.hostname;
    proxy = net.createServer((client) => {
      const server = net.connect(dbPort, dbHost);
      let offen = 0;
      client.on(
        "data",
        nachrichten((type) => {
          if (offen > 0) gepipelinet++;
          if (type === SYNC) offen++;
        }, true),
      );
      server.on(
        "data",
        nachrichten((type) => {
          if (type === READY_FOR_QUERY && offen > 0) offen--;
        }, false),
      );
      client.pipe(server).pipe(client);
      client.on("error", () => server.destroy());
      server.on("error", () => client.destroy());
    });
    await new Promise<void>((resolve) =>
      proxy.listen(0, "127.0.0.1", resolve),
    );
    ziel.hostname = "127.0.0.1";
    ziel.port = String((proxy.address() as net.AddressInfo).port);
    process.env.DATABASE_URL = ziel.toString();
  });

  afterAll(async () => {
    const g = globalThis as { pgClient?: { end: () => Promise<void> } };
    await g.pgClient?.end();
    proxy.close();
    if (urspruenglich === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = urspruenglich;
  });

  it("schickt auch bei vollem Pool nie eine zweite Abfrage vor der Antwort auf die erste", async () => {
    const { db } = await import("../index");
    // Mehr Abfragen als Verbindungen im Pool, wie zwei parallele Dashboards.
    const ergebnis = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        db.execute(sql`select ${i}::int as n, pg_sleep(0.02)`),
      ),
    );
    expect(ergebnis.map((rows) => rows[0].n)).toEqual(
      Array.from({ length: 30 }, (_, i) => i),
    );
    expect(gepipelinet).toBe(0);
  });
});
