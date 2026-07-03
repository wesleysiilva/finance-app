-- Multi-card: a `cards` entity; every card row/statement/summary/cash-flow line
-- scopes to a card. Existing data is migrated to a default Santander card.
-- Requires 0006 (card_month_summaries) to have been applied.

create table if not exists cards (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  bank       text not null default 'santander', -- picks the bill parser
  last4      text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);
alter table cards enable row level security;
drop policy if exists "own cards" on cards;
create policy "own cards" on cards
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- card_id on every card-scoped table
alter table card_transactions    add column if not exists card_id uuid references cards(id) on delete cascade;
alter table card_statements       add column if not exists card_id uuid references cards(id) on delete cascade;
alter table card_month_summaries  add column if not exists card_id uuid references cards(id) on delete cascade;
alter table cash_flow_lines       add column if not exists card_id uuid references cards(id) on delete cascade;

-- Data migration: one default card per user that has card data; assign rows.
do $$
declare u record; cid uuid;
begin
  for u in (
    select distinct user_id from card_transactions
    union select distinct user_id from card_statements
    union select distinct user_id from card_month_summaries
    union select distinct user_id from cash_flow_lines where kind = 'card_link'
  ) loop
    select id into cid from cards where user_id = u.user_id order by created_at limit 1;
    if cid is null then
      insert into cards (user_id, name, bank) values (u.user_id, 'Cartão Santander', 'santander')
      returning id into cid;
    end if;
    update card_transactions   set card_id = cid where user_id = u.user_id and card_id is null;
    update card_statements      set card_id = cid where user_id = u.user_id and card_id is null;
    update card_month_summaries set card_id = cid where user_id = u.user_id and card_id is null;
    -- link the existing card-linked cash-flow line(s) to the default card
    update cash_flow_lines set card_id = cid, name = 'Cartão Santander'
      where user_id = u.user_id and kind = 'card_link' and card_id is null;
    -- ensure a card-linked line exists for the card
    if not exists (select 1 from cash_flow_lines where user_id = u.user_id and kind = 'card_link' and card_id = cid) then
      insert into cash_flow_lines (user_id, name, direction, kind, card_id, sort_order)
      values (u.user_id, 'Cartão Santander', 'outflow', 'card_link', cid, 0);
    end if;
  end loop;
end $$;

alter table card_transactions   alter column card_id set not null;
alter table card_statements      alter column card_id set not null;
alter table card_month_summaries alter column card_id set not null;

-- Repoint composite PKs to include card_id.
alter table card_statements      drop constraint if exists card_statements_pkey;
alter table card_statements      add primary key (user_id, card_id, year, month);
alter table card_month_summaries drop constraint if exists card_month_summaries_pkey;
alter table card_month_summaries add primary key (user_id, card_id, year, month);

create index if not exists card_transactions_card_period_idx
  on card_transactions (card_id, year, month);

-- Recreate the summary trigger, now grouping by card_id.
create or replace function card_summary_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  create temp table if not exists _aff (user_id uuid, card_id uuid, year int, month int) on commit drop;
  truncate table _aff;
  if (tg_op in ('INSERT','UPDATE')) then
    insert into _aff select distinct user_id, card_id, year, month from new_rows;
  end if;
  if (tg_op in ('DELETE','UPDATE')) then
    insert into _aff select distinct user_id, card_id, year, month from old_rows;
  end if;

  insert into card_month_summaries (user_id,card_id,year,month,total,installments,subscriptions,is_statement,updated_at)
  select ct.user_id, ct.card_id, ct.year, ct.month,
         coalesce(sum(ct.amount),0),
         coalesce(sum(ct.amount) filter (where ct.type = 'installment'),0),
         coalesce(sum(ct.amount) filter (where ct.type = 'subscription'),0),
         coalesce(bool_or(ct.type <> 'installment'), false),
         now()
  from card_transactions ct
  join (select distinct user_id, card_id, year, month from _aff) a
    on a.user_id = ct.user_id and a.card_id = ct.card_id and a.year = ct.year and a.month = ct.month
  group by ct.user_id, ct.card_id, ct.year, ct.month
  on conflict (user_id,card_id,year,month) do update
    set total = excluded.total, installments = excluded.installments,
        subscriptions = excluded.subscriptions, is_statement = excluded.is_statement,
        updated_at = now();

  delete from card_month_summaries s
  using (select distinct user_id, card_id, year, month from _aff) a
  where s.user_id = a.user_id and s.card_id = a.card_id and s.year = a.year and s.month = a.month
    and not exists (
      select 1 from card_transactions ct
      where ct.user_id = a.user_id and ct.card_id = a.card_id and ct.year = a.year and ct.month = a.month
    );
  return null;
end $$;

-- Rebuild summaries per card.
insert into card_month_summaries (user_id,card_id,year,month,total,installments,subscriptions,is_statement)
select user_id, card_id, year, month,
       coalesce(sum(amount),0),
       coalesce(sum(amount) filter (where type = 'installment'),0),
       coalesce(sum(amount) filter (where type = 'subscription'),0),
       coalesce(bool_or(type <> 'installment'), false)
from card_transactions
group by user_id, card_id, year, month
on conflict (user_id,card_id,year,month) do update
  set total = excluded.total, installments = excluded.installments,
      subscriptions = excluded.subscriptions, is_statement = excluded.is_statement;
