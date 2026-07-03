-- Finance app — Phase 0/1 schema (cash flow + investments)
-- Postgres / Supabase. All tables are per-user and protected by RLS.

create extension if not exists pgcrypto;

-- Reusable updated_at trigger ------------------------------------------------
create or replace function set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Categories (card "F" dimension; used by the creatable combobox) ------------
create table if not exists categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  color       text,
  created_at  timestamptz not null default now(),
  unique (user_id, name)
);

-- Cash-flow lines: the named rows of Lancamentos (Aluguel, Luz, CLT, ...) ----
-- kind = 'card_link' marks the Santander row that is auto-filled from the
-- card statement total (read-only in the grid).
create table if not exists cash_flow_lines (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null,
  direction   text not null check (direction in ('outflow', 'inflow')),
  kind        text not null default 'regular' check (kind in ('regular', 'card_link')),
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (user_id, name)
);

-- One editable value per line per (year, month). Future months hold the
-- estimates imported from the spreadsheet (fully editable).
create table if not exists cash_flow_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  line_id     uuid not null references cash_flow_lines(id) on delete cascade,
  year        integer not null,
  month       integer not null check (month between 1 and 12),
  amount      numeric(14,2) not null default 0,
  note        text,
  updated_at  timestamptz not null default now(),
  unique (line_id, year, month)
);
create index if not exists cash_flow_entries_user_year_idx
  on cash_flow_entries (user_id, year);

-- Investments: simplified block (deposit / withdrawal / yield per month).
-- Total invested is computed: prev + deposit + yield - withdrawal.
create table if not exists investment_entries (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  year          integer not null,
  month         integer not null check (month between 1 and 12),
  deposit       numeric(14,2) not null default 0,
  withdrawal    numeric(14,2) not null default 0,
  yield_amount  numeric(14,2) not null default 0,
  updated_at    timestamptz not null default now(),
  unique (user_id, year, month)
);

-- Opening balances per year (first imported year is set explicitly; later
-- years are seeded by the importer from the prior December balance).
create table if not exists opening_balances (
  user_id   uuid not null references auth.users(id) on delete cascade,
  year      integer not null,
  checking  numeric(14,2) not null default 0,
  invested  numeric(14,2) not null default 0,
  primary key (user_id, year)
);

-- updated_at triggers
drop trigger if exists trg_cash_flow_entries_updated on cash_flow_entries;
create trigger trg_cash_flow_entries_updated before update on cash_flow_entries
  for each row execute function set_updated_at();

drop trigger if exists trg_investment_entries_updated on investment_entries;
create trigger trg_investment_entries_updated before update on investment_entries
  for each row execute function set_updated_at();
