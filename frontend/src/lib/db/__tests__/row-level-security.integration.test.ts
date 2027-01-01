/**
 * Jede Tabelle braucht Row Level Security
 * (drizzle/0008_enable_row_level_security.sql), auch neue.
 * Ohne erreichbare Datenbank ueberspringt die Datei sich selbst.
 */
import { describe, it, expect, afterAll } from "vitest";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const client = url ? postgres(url, { max: 1, connect_timeout: 3 }) : null;
const erreichbar = client
  ? await client`SELECT 1`.then(
      () => true,
      () => false,
    )
  : false;

afterAll(async () => {
  await client?.end();
});

describe.skipIf(!erreichbar)("Row Level Security", () => {
  it("ist auf jeder Tabelle in public aktiv", async () => {
    const offen = await client!`
      SELECT relname FROM pg_class
      WHERE relnamespace = 'public'::regnamespace
        AND relkind = 'r' AND NOT relrowsecurity
      ORDER BY relname`;
    expect(offen.map((r) => r.relname)).toEqual([]);
  });

  it("gilt nicht fuer den Eigentuemer, als der sich die App verbindet", async () => {
    const erzwungen = await client!`
      SELECT relname FROM pg_class
      WHERE relnamespace = 'public'::regnamespace
        AND relkind = 'r' AND relforcerowsecurity`;
    expect(erzwungen).toHaveLength(0);
  });
});
