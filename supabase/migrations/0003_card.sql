-- Phase 2 — credit-card engine: cardholders + card transactions.

-- Cardholders (main card + additional cards on the Santander bill).
create table if not exists cardholders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  label       text not null,
  last4       text,
  is_primary  boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (user_id, label)
);

-- Card transactions — mirrors the spreadsheet columns A–F, per statement month.
--   type: one_off | installment | subscription | payment | credit
--   installment_current / installment_total: set only for type='installment'
--   amount: the portion charged THIS month (one installment for installments)
create table if not exists card_transactions (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users(id) on delete cascade,
  year                integer not null,
  month               integer not null check (month between 1 and 12),
  description         text not null,
  tx_date             date,
  installment_current integer,
  installment_total   integer,
  amount              numeric(14,2) not null default 0,
  category_id         uuid references categories(id) on delete set null,
  cardholder_id       uuid references cardholders(id) on delete set null,
  type                text not null default 'one_off'
                        check (type in ('one_off','installment','subscription','payment','credit')),
  merchant_raw        text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists card_transactions_user_period_idx
  on card_transactions (user_id, year, month);

drop trigger if exists trg_card_transactions_updated on card_transactions;
create trigger trg_card_transactions_updated before update on card_transactions
  for each row execute function set_updated_at();

-- RLS
alter table cardholders       enable row level security;
alter table card_transactions enable row level security;

drop policy if exists "own cardholders" on cardholders;
create policy "own cardholders" on cardholders
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own card_transactions" on card_transactions;
create policy "own card_transactions" on card_transactions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
