-- ============================================================================
-- Migration: Wishlist (wishlist_items) & Monthly Planned Expenses (planned_expenses)
-- with strict Row Level Security (RLS: owner-only access).
-- Run in Supabase SQL Editor. Safe to re-run (idempotent).
-- ============================================================================

-- 1. Wishlist Items (Віш-ліст)
CREATE TABLE IF NOT EXISTS public.wishlist_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  price      NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (price >= 0),
  currency   TEXT NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  url        TEXT,
  image_url  TEXT,
  note       TEXT,
  priority   TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  status     TEXT NOT NULL DEFAULT 'wanted' CHECK (status IN ('wanted', 'planned', 'purchased')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wishlist_items_user_status
  ON public.wishlist_items (user_id, status, created_at DESC);

-- 2. Planned Monthly Expenses (План витрат на місяць за 5 рівнями пріоритетів)
CREATE TABLE IF NOT EXISTS public.planned_expenses (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title            TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
  amount           NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  currency         TEXT NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  month            TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  priority         TEXT NOT NULL DEFAULT 'important'
                   CHECK (priority IN ('critical', 'very_important', 'important', 'optional', 'want')),
  is_paid          BOOLEAN NOT NULL DEFAULT FALSE,
  wishlist_item_id UUID REFERENCES public.wishlist_items(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_planned_expenses_user_month
  ON public.planned_expenses (user_id, month, priority);

-- 3. Updated-at triggers (uses existing public.set_updated_at())
DROP TRIGGER IF EXISTS trg_wishlist_items_updated_at ON public.wishlist_items;
CREATE TRIGGER trg_wishlist_items_updated_at
  BEFORE UPDATE ON public.wishlist_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_planned_expenses_updated_at ON public.planned_expenses;
CREATE TRIGGER trg_planned_expenses_updated_at
  BEFORE UPDATE ON public.planned_expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Row Level Security (RLS)
ALTER TABLE public.wishlist_items   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planned_expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "wishlist_items_select_own" ON public.wishlist_items;
CREATE POLICY "wishlist_items_select_own" ON public.wishlist_items
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "wishlist_items_insert_own" ON public.wishlist_items;
CREATE POLICY "wishlist_items_insert_own" ON public.wishlist_items
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "wishlist_items_update_own" ON public.wishlist_items;
CREATE POLICY "wishlist_items_update_own" ON public.wishlist_items
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "wishlist_items_delete_own" ON public.wishlist_items;
CREATE POLICY "wishlist_items_delete_own" ON public.wishlist_items
  FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_expenses_select_own" ON public.planned_expenses;
CREATE POLICY "planned_expenses_select_own" ON public.planned_expenses
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_expenses_insert_own" ON public.planned_expenses;
CREATE POLICY "planned_expenses_insert_own" ON public.planned_expenses
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_expenses_update_own" ON public.planned_expenses;
CREATE POLICY "planned_expenses_update_own" ON public.planned_expenses
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "planned_expenses_delete_own" ON public.planned_expenses;
CREATE POLICY "planned_expenses_delete_own" ON public.planned_expenses
  FOR DELETE USING (auth.uid() = user_id);
