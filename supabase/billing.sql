-- Giornex: abbonamenti (scritti solo dal server; nessun accesso diretto dall'app)
create table if not exists public.billing_customers(
  user_id uuid primary key references auth.users(id) on delete cascade,
  customer text unique not null,
  email text,
  created_at timestamptz not null default now());
create table if not exists public.billing_subs(
  customer text primary key,
  sub text,
  status text not null,
  interval text,
  period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  ev_ts bigint,
  updated_at timestamptz not null default now());
create table if not exists public.billing_comp(
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text);
alter table public.billing_customers enable row level security;
alter table public.billing_subs enable row level security;
alter table public.billing_comp enable row level security;
grant all on public.billing_customers, public.billing_subs, public.billing_comp to service_role;
-- il titolare usa Pro gratis
insert into public.billing_comp(user_id, note) values ('067e6f59-f29d-4e46-a8c9-206cc1377030', 'Titolare') on conflict (user_id) do nothing;
