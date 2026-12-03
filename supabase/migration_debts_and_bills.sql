-- ============================================================================
-- Migration: Credit Limits, Installments (Розстрочки), Recurring Bills (Обов'язкові оплати)
-- and Smart Safe-to-Spend Debt Payoff Settings.
-- Safe to run in Supabase SQL Editor on an existing database (idempotent).
-- ============================================================================

-- 1. Credit limit columns on accounts (safe if already added)
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS credit_limit          NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  ADD COLUMN IF NOT EXISTS credit_used           NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit_used >= 0),
  ADD COLUMN IF NOT EXISTS monthly_interest_rate NUMERIC(5, 2)  NOT NULL DEFAULT 0.00 CHECK (monthly_interest_rate >= 0 AND monthly_interest_rate <= 100),
  ADD COLUMN IF NOT EXISTS interest_day          INTEGER        CHECK (interest_day IS NULL OR (interest_day >= 1 AND interest_day <= 31));

-- 2. Smart Safe-to-Spend & debt payoff preferences on user_settings
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS expected_monthly_income_uah NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (expected_monthly_income_uah >= 0),
  ADD COLUMN IF NOT EXISTS debt_payoff_strategy        TEXT           NOT NULL DEFAULT 'balanced' CHECK (debt_payoff_strategy IN ('minimum', 'balanced', 'aggressive')),
  ADD COLUMN IF NOT EXISTS extra_debt_payment_uah      NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (extra_debt_payment_uah >= 0);

-- 3. Installments (Розстрочки / Оплата частинами / Покупка частинами по картках)
CREATE TABLE IF NOT EXISTS public.installments (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id       UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  name             TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  total_amount     NUMERIC(14, 2) NOT NULL CHECK (total_amount > 0),
  remaining_amount NUMERIC(14, 2) NOT NULL CHECK (remaining_amount >= 0),
  monthly_payment  NUMERIC(14, 2) NOT NULL CHECK (monthly_payment > 0),
  monthly_fee_pct  NUMERIC(5, 2)  NOT NULL DEFAULT 0.00 CHECK (monthly_fee_pct >= 0 AND monthly_fee_pct <= 100),
  total_months     INTEGER        NOT NULL CHECK (total_months >= 1 AND total_months <= 120),
  paid_months      INTEGER        NOT NULL DEFAULT 0 CHECK (paid_months >= 0),
  payment_day      INTEGER        NOT NULL DEFAULT 1 CHECK (payment_day >= 1 AND payment_day <= 31),
  currency         TEXT           NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  is_active        BOOLEAN        NOT NULL DEFAULT TRUE,
  is_demo          BOOLEAN        NOT NULL DEFAULT FALSE,
  notes            TEXT,
  created_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_installments_user_active
  ON public.installments (user_id, is_active);

-- 4. Recurring Mandatory Monthly Bills (Обов'язкові щомісячні оплати)
CREATE TABLE IF NOT EXISTS public.recurring_bills (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id   UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  category_id  UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  name         TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  amount       NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  currency     TEXT           NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  due_day      INTEGER        NOT NULL DEFAULT 1 CHECK (due_day >= 1 AND due_day <= 31),
  is_essential BOOLEAN        NOT NULL DEFAULT TRUE,
  is_active    BOOLEAN        NOT NULL DEFAULT TRUE,
  is_demo      BOOLEAN        NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_recurring_bills_user_active
  ON public.recurring_bills (user_id, is_active);

-- 5. Updated-at triggers
DROP TRIGGER IF EXISTS trg_installments_updated_at ON public.installments;
CREATE TRIGGER trg_installments_updated_at
  BEFORE UPDATE ON public.installments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_recurring_bills_updated_at ON public.recurring_bills;
CREATE TRIGGER trg_recurring_bills_updated_at
  BEFORE UPDATE ON public.recurring_bills
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. Row Level Security (RLS)
ALTER TABLE public.installments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "installments_select_own" ON public.installments;
CREATE POLICY "installments_select_own" ON public.installments
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "installments_insert_own" ON public.installments;
CREATE POLICY "installments_insert_own" ON public.installments
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "installments_update_own" ON public.installments;
CREATE POLICY "installments_update_own" ON public.installments
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "installments_delete_own" ON public.installments;
CREATE POLICY "installments_delete_own" ON public.installments
  FOR DELETE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "recurring_bills_select_own" ON public.recurring_bills;
CREATE POLICY "recurring_bills_select_own" ON public.recurring_bills
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "recurring_bills_insert_own" ON public.recurring_bills;
CREATE POLICY "recurring_bills_insert_own" ON public.recurring_bills
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "recurring_bills_update_own" ON public.recurring_bills;
CREATE POLICY "recurring_bills_update_own" ON public.recurring_bills
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "recurring_bills_delete_own" ON public.recurring_bills;
CREATE POLICY "recurring_bills_delete_own" ON public.recurring_bills
  FOR DELETE USING (auth.uid() = user_id);
