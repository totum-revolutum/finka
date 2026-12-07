-- Optional manual monthly minimum payment override from bank statement (Monobank / OTP / PrivatBank)
alter table public.accounts
  add column if not exists min_payment numeric(14,2) default null;
