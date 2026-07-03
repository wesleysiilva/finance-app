-- Row-level security: every row belongs to one user; a user sees only their own.

alter table categories         enable row level security;
alter table cash_flow_lines    enable row level security;
alter table cash_flow_entries  enable row level security;
alter table investment_entries enable row level security;
alter table opening_balances   enable row level security;

-- categories
drop policy if exists "own categories" on categories;
create policy "own categories" on categories
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- cash_flow_lines
drop policy if exists "own cash_flow_lines" on cash_flow_lines;
create policy "own cash_flow_lines" on cash_flow_lines
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- cash_flow_entries
drop policy if exists "own cash_flow_entries" on cash_flow_entries;
create policy "own cash_flow_entries" on cash_flow_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- investment_entries
drop policy if exists "own investment_entries" on investment_entries;
create policy "own investment_entries" on investment_entries
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- opening_balances
drop policy if exists "own opening_balances" on opening_balances;
create policy "own opening_balances" on opening_balances
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
