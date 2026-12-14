-- Pannello di controllo Giornex: amministratori, attività giornaliera, novità in app
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.app_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
create index if not exists app_days_day on public.app_days(day);
create table if not exists public.app_news (
  id bigserial primary key,
  title text not null,
  body text not null default '',
  cta text not null default '',
  link text not null default '',
  aud text not null default 'all',
  active boolean not null default true,
  until timestamptz,
  created_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
alter table public.app_days enable row level security;
alter table public.app_news enable row level security;
revoke all on public.app_admins, public.app_days, public.app_news from anon, authenticated;
grant all on public.app_admins, public.app_days, public.app_news to service_role;
grant usage, select on sequence public.app_news_id_seq to service_role;

-- il titolare è amministratore
insert into public.app_admins(user_id) values ('067e6f59-f29d-4e46-a8c9-206cc1377030') on conflict do nothing;

-- soci fondatori: numero di posto sempre nuovo anche se qualcuno elimina l'account
create or replace function public.claim_founder(p_uid uuid, p_max int default 100)
returns json language plpgsql security definer set search_path = public as $$
declare r record; n int; s int;
begin
  select seat, created_at into r from billing_founders where user_id = p_uid;
  if found then return json_build_object('seat', r.seat, 'at', r.created_at); end if;
  perform pg_advisory_xact_lock(7426001);
  select count(*), coalesce(max(seat), 0) into n, s from billing_founders;
  if n >= p_max then return null; end if;
  insert into billing_founders(user_id, seat) values (p_uid, s + 1) returning seat, created_at into r;
  return json_build_object('seat', r.seat, 'at', r.created_at);
end $$;
revoke execute on function public.claim_founder(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_founder(uuid, int) to service_role;

select (select count(*) from app_admins) as amministratori, (select count(*) from app_news) as novita;
