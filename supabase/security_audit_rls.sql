-- ============================================================================
-- Фінка (Finka) — Final Security Audit & Strict Row Level Security (RLS) Script
-- ============================================================================
-- Run this script in Supabase Dashboard -> SQL Editor.
-- What it does:
--   1. Revokes direct table access from the unauthenticated `anon` role.
--   2. Enables & FORCES Row Level Security on every application table.
--   3. Drops ALL existing policies (including any accidental USING (true) / test policies).
--   4. Recreates strict SELECT / INSERT / UPDATE / DELETE policies exclusively
--      enforcing `auth.uid() = user_id` (both USING and WITH CHECK).
--   5. Reloads PostgREST schema cache.
-- ============================================================================

DO $$
DECLARE
  target_tables TEXT[] := ARRAY[
    'user_settings',
    'accounts',
    'categories',
    'category_rules',
    'transactions',
    'weekly_reports',
    'assets',
    'installments',
    'recurring_bills',
    'debts',
    'wishlist_items',
    'planned_expenses',
    'planned_incomes'
  ];
  tbl TEXT;
  pol RECORD;
BEGIN
  FOREACH tbl IN ARRAY target_tables LOOP
    -- Skip tables that do not exist in this project (e.g. legacy `debts` if using `installments`)
    IF to_regclass(format('public.%I', tbl)) IS NULL THEN
      CONTINUE;
    END IF;

    -- 1. Drop ALL existing policies on this table (removes any open USING (true) policies)
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = tbl
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl);
    END LOOP;

    -- 2. Enforce Row Level Security
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY;', tbl);

    -- 3. Block unauthenticated `anon` access completely; allow only `authenticated` (gated by RLS)
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated;', tbl);

    -- 4. Create strict owner-only policies (`auth.uid() = user_id`)
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (auth.uid() = user_id);',
      tbl || '_select_own', tbl
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);',
      tbl || '_insert_own', tbl
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
      tbl || '_update_own', tbl
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (auth.uid() = user_id);',
      tbl || '_delete_own', tbl
    );
  END LOOP;
END
$$;

-- Ensure RPC bootstrap function cannot be invoked by unauthenticated `anon` callers
DO $$
BEGIN
  IF to_regprocedure('public.bootstrap_user_profile()') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.bootstrap_user_profile() FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.bootstrap_user_profile() FROM anon;
    GRANT EXECUTE ON FUNCTION public.bootstrap_user_profile() TO authenticated;
  END IF;
END
$$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

-- Verification summary: confirm every table has rowsecurity = true and 4 owner-only policies
SELECT
  t.tablename,
  t.rowsecurity AS rls_enabled,
  COUNT(p.policyname) AS policy_count
FROM pg_tables t
LEFT JOIN pg_policies p
  ON p.schemaname = t.schemaname AND p.tablename = t.tablename
WHERE t.schemaname = 'public'
GROUP BY t.tablename, t.rowsecurity
ORDER BY t.tablename;
