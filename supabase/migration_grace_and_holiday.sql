-- ============================================================================
-- Migration: Credit Card Grace Period & Transfer Fee + Holiday Reserve
-- Safe to run in Supabase SQL Editor (idempotent).
-- ============================================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS in_grace_period         BOOLEAN        NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS grace_amount_needed     NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (grace_amount_needed >= 0),
  ADD COLUMN IF NOT EXISTS grace_due_day           INTEGER        CHECK (grace_due_day IS NULL OR (grace_due_day >= 1 AND grace_due_day <= 31)),
  ADD COLUMN IF NOT EXISTS credit_transfer_fee_pct NUMERIC(5, 2)  NOT NULL DEFAULT 4.00 CHECK (credit_transfer_fee_pct >= 0 AND credit_transfer_fee_pct <= 100);

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS holiday_reserve_uah     NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (holiday_reserve_uah >= 0);

-- Force PostgREST to refresh its schema cache immediately
NOTIFY pgrst, 'reload schema';
