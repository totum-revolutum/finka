-- Daily Safe-to-Spend separation & one-off transaction exclusion:
-- 1) user_settings: daily_categories (TEXT[]), daily_weekly_limit (NUMERIC), exclude_planned_from_daily (BOOLEAN)
-- 2) transactions: exclude_from_daily (BOOLEAN DEFAULT FALSE)

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS daily_categories TEXT[] DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS daily_weekly_limit NUMERIC(14, 2) DEFAULT NULL
    CHECK (daily_weekly_limit IS NULL OR daily_weekly_limit >= 0),
  ADD COLUMN IF NOT EXISTS exclude_planned_from_daily BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS exclude_from_daily BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_transactions_exclude_from_daily
  ON public.transactions (user_id)
  WHERE exclude_from_daily = TRUE;
