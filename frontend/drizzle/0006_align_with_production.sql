-- Gleicht per Drizzle aufgebaute (lokale) Datenbanken an die Produktion an,
-- die aus db/init.sql entstanden ist:
--   * idx_ingredients_name_lower stand nur in db/init.sql (Zutaten-Autocomplete).
--   * idx_users_email ist in der Produktion ein normaler Index; die Eindeutigkeit
--     sichert bereits der UNIQUE-Constraint auf users.email.
-- Nur fuer lokale Datenbanken: die Produktion hat diesen Stand bereits.

CREATE INDEX IF NOT EXISTS idx_ingredients_name_lower ON ingredients (LOWER(TRIM(name)));
--> statement-breakpoint
DROP INDEX IF EXISTS idx_users_email;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
