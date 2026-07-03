-- Pix: manually-entered Pix transactions, grouped by month/year like the card.
-- Also adds a single 'Pix' cash-flow outflow line per user (kind 'pix_link'),
-- auto-filled from the monthly Pix total. Requires 0007.

-- Allow the new 'pix_link' line kind (constraint was defined inline in 0001).
alter table cash_flow_lines drop constraint if exists cash_flow_lines_kind_check;
alter table cash_flow_lines
  add constraint cash_flow_lines_kind_check
  check (kind in ('regular', 'card_link', 'pix_link'));

-- Pix entries. year/month are derived from tx_date on write (kept explicit so
-- month/year grouping mirrors card_transactions exactly).
create table if not exists pix_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  year        integer not null,
  month       integer not null check (month between 1 and 12),
  tx_date     date not null,
  recipient   text,
  category_id uuid references categories(id) on delete set null,
  amount      numeric(14,2) not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists pix_entries_user_period_idx
  on pix_entries (user_id, year, month);

drop trigger if exists trg_pix_entries_updated on pix_entries;
create trigger trg_pix_entries_updated before update on pix_entries
  for each row execute function set_updated_at();

alter table pix_entries enable row level security;
drop policy if exists "own pix_entries" on pix_entries;
create policy "own pix_entries" on pix_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- One 'Pix' outflow line per user that already has cash-flow lines. Ordering by
-- kind ('card_link' < 'pix_link' < 'regular') puts it right after the card
-- lines and before the regular outflows.
do $$
declare u record;
begin
  for u in (select distinct user_id from cash_flow_lines) loop
    if not exists (
      select 1 from cash_flow_lines where user_id = u.user_id and kind = 'pix_link'
    ) then
      insert into cash_flow_lines (user_id, name, direction, kind, sort_order)
      values (u.user_id, 'Pix', 'outflow', 'pix_link', 100)
      on conflict (user_id, name) do nothing;
    end if;
  end loop;
end $$;
