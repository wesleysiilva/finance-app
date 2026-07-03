-- Stores the bill's own stated total ("Saldo Desta Fatura") per statement
-- month, so the app can show calculated-vs-billed reconciliation.
create table if not exists card_statements (
  user_id         uuid not null references auth.users(id) on delete cascade,
  year            integer not null,
  month           integer not null check (month between 1 and 12),
  statement_total numeric(14,2),
  imported_at     timestamptz not null default now(),
  primary key (user_id, year, month)
);

alter table card_statements enable row level security;
drop policy if exists "own card_statements" on card_statements;
create policy "own card_statements" on card_statements
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
