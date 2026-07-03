-- Persistent "learned" category per merchant description. Survives resets of
-- card_transactions, so category auto-fill on import keeps working.
create table if not exists merchant_rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  pattern     text not null, -- normalized merchant description
  category_id uuid not null references categories(id) on delete cascade,
  updated_at  timestamptz not null default now(),
  unique (user_id, pattern)
);

drop trigger if exists trg_merchant_rules_updated on merchant_rules;
create trigger trg_merchant_rules_updated before update on merchant_rules
  for each row execute function set_updated_at();

alter table merchant_rules enable row level security;
drop policy if exists "own merchant_rules" on merchant_rules;
create policy "own merchant_rules" on merchant_rules
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
