-- Row Level Security fuer alle Tabellen der App (Supabase-Empfehlung fuer
-- `public`). Die App verbindet sich als Tabelleneigentuemer, fuer den RLS ohne
-- FORCE nicht gilt — deshalb braucht es keine Policies.
-- Idempotent, damit die Datei im Supabase-SQL-Editor wiederholbar ist.
DO $$
DECLARE
  tbl text;
  api_role text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'users', 'images', 'recipes', 'ingredients', 'recipe_notes',
    'recipe_cook_logs', 'shopping_list_items', 'meal_plans', 'collections',
    'collection_recipes', 're_embed_jobs', 'alembic_version'
  ] LOOP
    CONTINUE WHEN to_regclass('public.' || tbl) IS NULL;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', tbl, api_role);
      END IF;
    END LOOP;
  END LOOP;
END;
$$;
