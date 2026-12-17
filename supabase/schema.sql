-- ============================================================================
-- Фінка (Finka) — Personal Finance & Investments PWA
-- Supabase PostgreSQL Schema with Row Level Security (RLS)
-- ============================================================================
-- Run this script in the Supabase SQL Editor (https://supabase.com/dashboard).
-- Safe to re-run for functions/triggers; tables use IF NOT EXISTS.
-- ============================================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 2. Utility Trigger Function: updated_at
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 3. Tables
-- ============================================================================

-- 3.1 User Settings (budget & Safe-to-Spend preferences)
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id                     UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  base_currency               TEXT NOT NULL DEFAULT 'UAH' CHECK (base_currency IN ('UAH', 'USD', 'EUR')),
  monthly_budget_uah          NUMERIC(14, 2) NOT NULL DEFAULT 30000.00 CHECK (monthly_budget_uah >= 0),
  weekly_budget_uah           NUMERIC(14, 2) NOT NULL DEFAULT 7500.00 CHECK (weekly_budget_uah >= 0),
  savings_reserve_uah         NUMERIC(14, 2) NOT NULL DEFAULT 5000.00 CHECK (savings_reserve_uah >= 0),
  expected_monthly_income_uah NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (expected_monthly_income_uah >= 0),
  holiday_reserve_uah         NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (holiday_reserve_uah >= 0),
  debt_payoff_strategy        TEXT NOT NULL DEFAULT 'balanced' CHECK (debt_payoff_strategy IN ('minimum', 'balanced', 'aggressive')),
  extra_debt_payment_uah      NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (extra_debt_payment_uah >= 0),
  daily_categories            TEXT[] DEFAULT NULL,
  daily_weekly_limit          NUMERIC(14, 2) DEFAULT NULL CHECK (daily_weekly_limit IS NULL OR daily_weekly_limit >= 0),
  exclude_planned_from_daily  BOOLEAN NOT NULL DEFAULT TRUE,
  theme                       TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.2 Accounts (cards, cash wallets, savings accounts, credit limits)
CREATE TABLE IF NOT EXISTS public.accounts (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name                  TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  type                  TEXT NOT NULL DEFAULT 'card' CHECK (type IN ('card', 'cash', 'savings', 'brokerage')),
  bank                  TEXT NOT NULL DEFAULT 'other' CHECK (bank IN ('monobank', 'privatbank', 'pumb', 'sense', 'cash', 'other')),
  currency              TEXT NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  balance               NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  credit_limit            NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  credit_used             NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit_used >= 0),
  monthly_interest_rate   NUMERIC(5, 2)  NOT NULL DEFAULT 0.00 CHECK (monthly_interest_rate >= 0 AND monthly_interest_rate <= 100),
  interest_day            INTEGER        CHECK (interest_day IS NULL OR (interest_day >= 1 AND interest_day <= 31)),
  in_grace_period         BOOLEAN        NOT NULL DEFAULT FALSE,
  grace_amount_needed     NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (grace_amount_needed >= 0),
  grace_due_day           INTEGER        CHECK (grace_due_day IS NULL OR (grace_due_day >= 1 AND grace_due_day <= 31)),
  min_payment             NUMERIC(14, 2) DEFAULT NULL CHECK (min_payment IS NULL OR min_payment >= 0),
  credit_transfer_fee_pct NUMERIC(5, 2)  NOT NULL DEFAULT 4.00 CHECK (credit_transfer_fee_pct >= 0 AND credit_transfer_fee_pct <= 100),
  color                 TEXT NOT NULL DEFAULT '#10b981',
  is_default            BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived           BOOLEAN NOT NULL DEFAULT FALSE,
  is_demo               BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3.3 Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  type           TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('expense', 'income', 'transfer')),
  icon           TEXT NOT NULL DEFAULT 'tag',
  color          TEXT NOT NULL DEFAULT '#6366f1',
  monthly_budget NUMERIC(14, 2) CHECK (monthly_budget IS NULL OR monthly_budget >= 0),
  is_system      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate category names per user and type
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_user_name_type
  ON public.categories (user_id, lower(name), type);

-- 3.4 Category Rules (auto-categorization rules: user-defined & Gemini-created)
CREATE TABLE IF NOT EXISTS public.category_rules (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pattern     TEXT NOT NULL CHECK (char_length(trim(pattern)) > 0),
  match_type  TEXT NOT NULL DEFAULT 'contains' CHECK (match_type IN ('contains', 'exact', 'regex')),
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  source      TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user', 'ai', 'demo')),
  priority    INTEGER NOT NULL DEFAULT 10,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_category_rules_user_pattern
  ON public.category_rules (user_id, lower(pattern));

-- 3.5 Transactions
CREATE TABLE IF NOT EXISTS public.transactions (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  account_id       UUID REFERENCES public.accounts(id) ON DELETE SET NULL,
  category_id      UUID REFERENCES public.categories(id) ON DELETE SET NULL,
  type             TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
  amount           NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  currency         TEXT NOT NULL DEFAULT 'UAH' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'PLN', 'USDT')),
  amount_uah       NUMERIC(14, 2) NOT NULL CHECK (amount_uah >= 0),
  exchange_rate    NUMERIC(14, 6) NOT NULL DEFAULT 1.000000 CHECK (exchange_rate > 0),
  merchant         TEXT,
  description      TEXT NOT NULL DEFAULT '',
  occurred_at      TIMESTAMPTZ NOT NULL,
  -- SHA-256 of (YYYY-MM-DD + amount + currency + normalized description) for deduplication
  tx_hash          TEXT,
  transfer_pair_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL,
  source           TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'pdf_import', 'demo')),
  is_demo          BOOLEAN NOT NULL DEFAULT FALSE,
  exclude_from_daily BOOLEAN NOT NULL DEFAULT FALSE,
  metadata         JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce per-user deduplication at the database level (NULL tx_hash rows are distinct in Postgres)
CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_user_tx_hash
  ON public.transactions (user_id, tx_hash);

CREATE INDEX IF NOT EXISTS idx_transactions_user_occurred_at
  ON public.transactions (user_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_transactions_user_category
  ON public.transactions (user_id, category_id);

CREATE INDEX IF NOT EXISTS idx_transactions_user_type_date
  ON public.transactions (user_id, type, occurred_at DESC);

-- 3.6 Weekly Reports (AI Weekly Digest)
CREATE TABLE IF NOT EXISTS public.weekly_reports (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start            DATE NOT NULL,
  week_end              DATE NOT NULL,
  total_expense_uah     NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  total_income_uah      NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  prev_week_expense_uah NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  delta_uah             NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  delta_pct             NUMERIC(8, 2),
  -- JSON arrays: [{ category_id, name, color, amount_uah, share_pct, count }]
  top_categories        JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- JSON arrays: [{ id, merchant, description, amount_uah, occurred_at, category_name }]
  largest_expenses      JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Gemini textual review
  ai_summary            TEXT NOT NULL DEFAULT '',
  ai_overspending_notes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ai_tips               JSONB NOT NULL DEFAULT '[]'::jsonb,
  model_used            TEXT NOT NULL DEFAULT 'gemini-3.8-flash',
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_weekly_reports_dates CHECK (week_end >= week_start)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_weekly_reports_user_week
  ON public.weekly_reports (user_id, week_start);

-- 3.7 Assets (Currency savings, OVDP / ОВДП, ETF, Crypto, Deposits)
CREATE TABLE IF NOT EXISTS public.assets (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  ticker        TEXT,
  asset_type    TEXT NOT NULL CHECK (asset_type IN ('currency', 'ovdp', 'etf', 'crypto', 'deposit', 'other')),
  quantity      NUMERIC(18, 8) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  avg_buy_price NUMERIC(14, 4) NOT NULL DEFAULT 1 CHECK (avg_buy_price >= 0),
  current_price NUMERIC(14, 4) NOT NULL DEFAULT 1 CHECK (current_price >= 0),
  currency      TEXT NOT NULL DEFAULT 'USD' CHECK (currency IN ('UAH', 'USD', 'EUR', 'GBP', 'USDT')),
  yield_pct     NUMERIC(6, 2),
  maturity_date DATE,
  notes         TEXT,
  is_demo       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assets_user_type
  ON public.assets (user_id, asset_type);

-- 3.8 Installments (Розстрочки / Оплата частинами по картках)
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

-- 3.9 Recurring Mandatory Monthly Bills (Обов'язкові щомісячні оплати)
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

-- 3.10 Wishlist Items (Віш-ліст)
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

-- 3.11 Planned Monthly Expenses (План витрат на місяць за 5 рівнями пріоритетів)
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
  linked_tag       TEXT DEFAULT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS planned_expense_id UUID DEFAULT NULL
    REFERENCES public.planned_expenses(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_planned_expense_id
  ON public.transactions (planned_expense_id)
  WHERE planned_expense_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_planned_expenses_user_month
  ON public.planned_expenses (user_id, month, priority);

-- 3.12 Planned Incomes (Заплановані доходи)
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

-- ============================================================================
-- 4. Updated-at Triggers
-- ============================================================================
DROP TRIGGER IF EXISTS trg_user_settings_updated_at ON public.user_settings;
CREATE TRIGGER trg_user_settings_updated_at
  BEFORE UPDATE ON public.user_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_accounts_updated_at ON public.accounts;
CREATE TRIGGER trg_accounts_updated_at
  BEFORE UPDATE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at
  BEFORE UPDATE ON public.categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_category_rules_updated_at ON public.category_rules;
CREATE TRIGGER trg_category_rules_updated_at
  BEFORE UPDATE ON public.category_rules
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_transactions_updated_at ON public.transactions;
CREATE TRIGGER trg_transactions_updated_at
  BEFORE UPDATE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_weekly_reports_updated_at ON public.weekly_reports;
CREATE TRIGGER trg_weekly_reports_updated_at
  BEFORE UPDATE ON public.weekly_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_assets_updated_at ON public.assets;
CREATE TRIGGER trg_assets_updated_at
  BEFORE UPDATE ON public.assets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_installments_updated_at ON public.installments;
CREATE TRIGGER trg_installments_updated_at
  BEFORE UPDATE ON public.installments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_recurring_bills_updated_at ON public.recurring_bills;
CREATE TRIGGER trg_recurring_bills_updated_at
  BEFORE UPDATE ON public.recurring_bills
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. Row Level Security (RLS)
-- ============================================================================
ALTER TABLE public.user_settings   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.category_rules  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weekly_reports  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assets          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recurring_bills ENABLE ROW LEVEL SECURITY;

-- user_settings policies
DROP POLICY IF EXISTS "user_settings_select_own" ON public.user_settings;
CREATE POLICY "user_settings_select_own" ON public.user_settings
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_settings_insert_own" ON public.user_settings;
CREATE POLICY "user_settings_insert_own" ON public.user_settings
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_settings_update_own" ON public.user_settings;
CREATE POLICY "user_settings_update_own" ON public.user_settings
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_settings_delete_own" ON public.user_settings;
CREATE POLICY "user_settings_delete_own" ON public.user_settings
  FOR DELETE USING (auth.uid() = user_id);

-- accounts policies
DROP POLICY IF EXISTS "accounts_select_own" ON public.accounts;
CREATE POLICY "accounts_select_own" ON public.accounts
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "accounts_insert_own" ON public.accounts;
CREATE POLICY "accounts_insert_own" ON public.accounts
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "accounts_update_own" ON public.accounts;
CREATE POLICY "accounts_update_own" ON public.accounts
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "accounts_delete_own" ON public.accounts;
CREATE POLICY "accounts_delete_own" ON public.accounts
  FOR DELETE USING (auth.uid() = user_id);

-- categories policies
DROP POLICY IF EXISTS "categories_select_own" ON public.categories;
CREATE POLICY "categories_select_own" ON public.categories
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "categories_insert_own" ON public.categories;
CREATE POLICY "categories_insert_own" ON public.categories
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "categories_update_own" ON public.categories;
CREATE POLICY "categories_update_own" ON public.categories
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "categories_delete_own" ON public.categories;
CREATE POLICY "categories_delete_own" ON public.categories
  FOR DELETE USING (auth.uid() = user_id);

-- category_rules policies
DROP POLICY IF EXISTS "category_rules_select_own" ON public.category_rules;
CREATE POLICY "category_rules_select_own" ON public.category_rules
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "category_rules_insert_own" ON public.category_rules;
CREATE POLICY "category_rules_insert_own" ON public.category_rules
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "category_rules_update_own" ON public.category_rules;
CREATE POLICY "category_rules_update_own" ON public.category_rules
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "category_rules_delete_own" ON public.category_rules;
CREATE POLICY "category_rules_delete_own" ON public.category_rules
  FOR DELETE USING (auth.uid() = user_id);

-- transactions policies
DROP POLICY IF EXISTS "transactions_select_own" ON public.transactions;
CREATE POLICY "transactions_select_own" ON public.transactions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "transactions_insert_own" ON public.transactions;
CREATE POLICY "transactions_insert_own" ON public.transactions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "transactions_update_own" ON public.transactions;
CREATE POLICY "transactions_update_own" ON public.transactions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "transactions_delete_own" ON public.transactions;
CREATE POLICY "transactions_delete_own" ON public.transactions
  FOR DELETE USING (auth.uid() = user_id);

-- weekly_reports policies
DROP POLICY IF EXISTS "weekly_reports_select_own" ON public.weekly_reports;
CREATE POLICY "weekly_reports_select_own" ON public.weekly_reports
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "weekly_reports_insert_own" ON public.weekly_reports;
CREATE POLICY "weekly_reports_insert_own" ON public.weekly_reports
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "weekly_reports_update_own" ON public.weekly_reports;
CREATE POLICY "weekly_reports_update_own" ON public.weekly_reports
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "weekly_reports_delete_own" ON public.weekly_reports;
CREATE POLICY "weekly_reports_delete_own" ON public.weekly_reports
  FOR DELETE USING (auth.uid() = user_id);

-- assets policies
DROP POLICY IF EXISTS "assets_select_own" ON public.assets;
CREATE POLICY "assets_select_own" ON public.assets
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "assets_insert_own" ON public.assets;
CREATE POLICY "assets_insert_own" ON public.assets
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "assets_update_own" ON public.assets;
CREATE POLICY "assets_update_own" ON public.assets
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "assets_delete_own" ON public.assets;
CREATE POLICY "assets_delete_own" ON public.assets
  FOR DELETE USING (auth.uid() = user_id);

-- installments policies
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

-- recurring_bills policies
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

-- ============================================================================
-- 6. Default Onboarding Seed Function & Auth Trigger
-- ============================================================================
CREATE OR REPLACE FUNCTION public.seed_user_defaults(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Default user settings
  INSERT INTO public.user_settings (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  -- Default accounts (only if user has no accounts yet)
  IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE user_id = p_user_id) THEN
    INSERT INTO public.accounts (user_id, name, type, bank, currency, balance, color, is_default)
    VALUES
      (p_user_id, 'Monobank Чорна', 'card', 'monobank', 'UAH', 0.00, '#18181b', TRUE),
      (p_user_id, 'Готівка', 'cash', 'cash', 'UAH', 0.00, '#10b981', FALSE);
  END IF;

  -- Default Ukrainian categories (idempotent via unique index)
  INSERT INTO public.categories (user_id, name, type, icon, color, is_system)
  VALUES
    (p_user_id, 'Продукти',            'expense',  'shopping-cart',  '#22c55e', TRUE),
    (p_user_id, 'Кафе та ресторани',   'expense',  'coffee',         '#f97316', TRUE),
    (p_user_id, 'Транспорт',           'expense',  'car',            '#3b82f6', TRUE),
    (p_user_id, 'Комунальні та зв''язок', 'expense', 'home',         '#06b6d4', TRUE),
    (p_user_id, 'Здоров''я та аптеки', 'expense',  'heart-pulse',    '#ef4444', TRUE),
    (p_user_id, 'Покупки та одяг',     'expense',  'shopping-bag',   '#a855f7', TRUE),
    (p_user_id, 'Розваги та дозвілля', 'expense',  'gamepad-2',      '#ec4899', TRUE),
    (p_user_id, 'Підписки та сервіси', 'expense',  'repeat',         '#8b5cf6', TRUE),
    (p_user_id, 'Доставка та пошта',   'expense',  'package',        '#eab308', TRUE),
    (p_user_id, 'Інші витрати',        'expense',  'more-horizontal','#64748b', TRUE),
    (p_user_id, 'Зарплата',            'income',   'briefcase',      '#10b981', TRUE),
    (p_user_id, 'Фріланс та підробіток','income',  'laptop',         '#14b8a6', TRUE),
    (p_user_id, 'Кешбек та відсотки',  'income',   'percent',        '#0ea5e9', TRUE),
    (p_user_id, 'Інший дохід',         'income',   'plus-circle',    '#84cc16', TRUE),
    (p_user_id, 'Внутрішній переказ',  'transfer', 'arrow-left-right','#6366f1', TRUE)
  ON CONFLICT (user_id, lower(name), type) DO NOTHING;
END;
$$;

-- Trigger executed automatically on new Supabase Auth user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_user_defaults(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Callable RPC for already-registered users (uses auth.uid(), safe with RLS)
CREATE OR REPLACE FUNCTION public.bootstrap_user_profile()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  PERFORM public.seed_user_defaults(auth.uid());
END;
$$;
