-- Einkaufsliste: eine Zeile je Zutat und Quelle.
--
-- 0003 erlaubte je Zutat nur eine Zeile, ohne Quelle. "Einkaufsliste aus
-- Wochenplan" fuegt aber dieselbe Zutat aus mehreren Rezepten ein und muss
-- seine Zeilen spaeter ersetzen koennen. Neu gilt der Index je Quelle: eigene
-- Eintraege (meal_plan_entry_id NULL) oder ein Wochenplan-Eintrag; die Liste
-- zeigt die Summe (frontend/src/lib/shopping/consolidate.ts).
--
-- Wird ein Wochenplan-Eintrag geloescht, verschwinden seine Zeilen mit ihm
-- (CASCADE statt SET NULL, das sie zu eigenen Eintraegen gemacht haette).
-- Idempotent, damit die Datei auch im Supabase-SQL-Editor wiederholbar ist.

DROP INDEX IF EXISTS idx_shopping_list_unique_ingredient;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS idx_shopping_list_unique_item ON shopping_list_items (user_id, lower(trim(ingredient_name)), lower(trim(coalesce(unit, ''))), coalesce(meal_plan_entry_id, '00000000-0000-0000-0000-000000000000'::uuid));
--> statement-breakpoint
ALTER TABLE shopping_list_items DROP CONSTRAINT IF EXISTS shopping_list_items_meal_plan_entry_id_meal_plans_id_fk;
--> statement-breakpoint
ALTER TABLE shopping_list_items DROP CONSTRAINT IF EXISTS shopping_list_items_meal_plan_entry_id_fkey;
--> statement-breakpoint
ALTER TABLE shopping_list_items ADD CONSTRAINT shopping_list_items_meal_plan_entry_id_fkey FOREIGN KEY (meal_plan_entry_id) REFERENCES meal_plans(id) ON DELETE CASCADE;
