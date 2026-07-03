-- Per-(user,year,month) card summary "header". Kept in sync by triggers on
-- card_transactions so Cash Flow and the Dashboard read pre-aggregated totals
-- instead of scanning every transaction.
create table if not exists card_month_summaries (
  user_id       uuid not null references auth.users(id) on delete cascade,
  year          integer not null,
  month         integer not null check (month between 1 and 12),
  total         numeric(14,2) not null default 0, -- sum of all amounts
  installments  numeric(14,2) not null default 0, -- sum where type='installment'
  subscriptions numeric(14,2) not null default 0, -- sum where type='subscription'
  is_statement  boolean not null default false,   -- month has any non-installment row (a real imported bill)
  updated_at    timestamptz not null default now(),
  primary key (user_id, year, month)
);

alter table card_month_summaries enable row level security;
drop policy if exists "own card_month_summaries" on card_month_summaries;
create policy "own card_month_summaries" on card_month_summaries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Recompute the summaries for exactly the (user,year,month) touched by the
-- statement (uses transition tables → one aggregate regardless of row count).
create or replace function card_summary_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  create temp table if not exists _aff (user_id uuid, year int, month int) on commit drop;
  truncate table _aff;

  if (tg_op in ('INSERT','UPDATE')) then
    insert into _aff select distinct user_id, year, month from new_rows;
  end if;
  if (tg_op in ('DELETE','UPDATE')) then
    insert into _aff select distinct user_id, year, month from old_rows;
  end if;

  -- upsert summaries for affected months that still have rows
  insert into card_month_summaries (user_id,year,month,total,installments,subscriptions,is_statement,updated_at)
  select ct.user_id, ct.year, ct.month,
         coalesce(sum(ct.amount),0),
         coalesce(sum(ct.amount) filter (where ct.type = 'installment'),0),
         coalesce(sum(ct.amount) filter (where ct.type = 'subscription'),0),
         coalesce(bool_or(ct.type <> 'installment'), false),
         now()
  from card_transactions ct
  join (select distinct user_id, year, month from _aff) a
    on a.user_id = ct.user_id and a.year = ct.year and a.month = ct.month
  group by ct.user_id, ct.year, ct.month
  on conflict (user_id,year,month) do update
    set total = excluded.total, installments = excluded.installments,
        subscriptions = excluded.subscriptions, is_statement = excluded.is_statement,
        updated_at = now();

  -- drop summaries for affected months that no longer have any rows
  delete from card_month_summaries s
  using (select distinct user_id, year, month from _aff) a
  where s.user_id = a.user_id and s.year = a.year and s.month = a.month
    and not exists (
      select 1 from card_transactions ct
      where ct.user_id = a.user_id and ct.year = a.year and ct.month = a.month
    );

  return null;
end $$;

drop trigger if exists card_tx_summary_ins on card_transactions;
create trigger card_tx_summary_ins after insert on card_transactions
  referencing new table as new_rows for each statement execute function card_summary_refresh();

drop trigger if exists card_tx_summary_upd on card_transactions;
create trigger card_tx_summary_upd after update on card_transactions
  referencing new table as new_rows old table as old_rows for each statement execute function card_summary_refresh();

drop trigger if exists card_tx_summary_del on card_transactions;
create trigger card_tx_summary_del after delete on card_transactions
  referencing old table as old_rows for each statement execute function card_summary_refresh();

-- Backfill from existing transactions.
insert into card_month_summaries (user_id,year,month,total,installments,subscriptions,is_statement)
select user_id, year, month,
       coalesce(sum(amount),0),
       coalesce(sum(amount) filter (where type = 'installment'),0),
       coalesce(sum(amount) filter (where type = 'subscription'),0),
       coalesce(bool_or(type <> 'installment'), false)
from card_transactions
group by user_id, year, month
on conflict (user_id,year,month) do update
  set total = excluded.total, installments = excluded.installments,
      subscriptions = excluded.subscriptions, is_statement = excluded.is_statement;
