-- ============================================================================
-- Migration: Add credit limit & monthly interest tracking to public.accounts
-- Run this in Supabase SQL Editor if you already executed schema.sql earlier.
-- ============================================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS credit_limit          NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  ADD COLUMN IF NOT EXISTS credit_used           NUMERIC(14, 2) NOT NULL DEFAULT 0.00 CHECK (credit_used >= 0),
  ADD COLUMN IF NOT EXISTS monthly_interest_rate NUMERIC(5, 2)  NOT NULL DEFAULT 0.00 CHECK (monthly_interest_rate >= 0 AND monthly_interest_rate <= 100),
  ADD COLUMN IF NOT EXISTS interest_day          INTEGER        CHECK (interest_day IS NULL OR (interest_day >= 1 AND interest_day <= 31));
