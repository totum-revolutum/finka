-- ============================================================================
-- Migration: Planned Incomes (planned_incomes) with Row Level Security (RLS)
-- Safe to run in Supabase SQL Editor (idempotent).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.planned_incomes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title         TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  amount        NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  currency      TEXT NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  expected_date DATE NOT NULL,
  certainty     TEXT NOT NULL DEFAULT 'guaranteed' CHECK (certainty IN ('guaranteed', 'expected')),
  is_received   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_planned_incomes_user_date
  ON public.planned_incomes (user_id, expected_date ASC, is_received);

DROP TRIGGER IF EXISTS trg_planned_incomes_updated_at ON public.planned_incomes;
CREATE TRIGGER trg_planned_incomes_updated_at
  BEFORE UPDATE ON public.planned_incomes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.planned_incomes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "planned_incomes_select_own" ON public.planned_incomes;
CREATE POLICY "planned_incomes_select_own" ON public.planned_incomes
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_incomes_insert_own" ON public.planned_incomes;
CREATE POLICY "planned_incomes_insert_own" ON public.planned_incomes
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_incomes_update_own" ON public.planned_incomes;
CREATE POLICY "planned_incomes_update_own" ON public.planned_incomes
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_incomes_delete_own" ON public.planned_incomes;
CREATE POLICY "planned_incomes_delete_own" ON public.planned_incomes
  FOR DELETE USING (auth.uid() = user_id);

NOTIFY pgrst, 'reload schema';
