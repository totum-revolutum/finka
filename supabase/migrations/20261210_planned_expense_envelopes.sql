-- Envelope budgeting for planned_expenses:
-- 1) linked_tag on planned_expenses for automatic matching by transaction category/tag (case-insensitive)
-- 2) planned_expense_id on transactions for manual 1-click linking of specific receipts

ALTER TABLE public.planned_expenses
  ADD COLUMN IF NOT EXISTS linked_tag TEXT DEFAULT NULL;

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS planned_expense_id UUID DEFAULT NULL
    REFERENCES public.planned_expenses(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_planned_expense_id
  ON public.transactions (planned_expense_id)
  WHERE planned_expense_id IS NOT NULL;
