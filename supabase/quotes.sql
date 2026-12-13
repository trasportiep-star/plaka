-- Giornex: preventivi pubblicati per l'accettazione online
create table if not exists public.quotes_pub(
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  qid text not null,
  data jsonb not null,
  status text not null default 'i' check (status in ('i','a','r')),
  acc_name text, acc_note text, answered_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id, qid));
alter table public.quotes_pub enable row level security;
drop policy if exists quotes_own_select on public.quotes_pub;
create policy quotes_own_select on public.quotes_pub for select to authenticated using (auth.uid() = user_id);
grant select on public.quotes_pub to authenticated;
grant all on public.quotes_pub to service_role;
