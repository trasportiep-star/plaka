-- PLAKA - configurazione database Supabase (incolla tutto nello SQL Editor e premi Run)

-- 1) Dati dell'utente (un solo record per persona)
create table if not exists public.fogli_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  ts bigint not null default 0,
  dev text,
  updated_at timestamptz not null default now()
);
alter table public.fogli_state enable row level security;
drop policy if exists "fogli_own_select" on public.fogli_state;
drop policy if exists "fogli_own_insert" on public.fogli_state;
drop policy if exists "fogli_own_update" on public.fogli_state;
drop policy if exists "fogli_own_delete" on public.fogli_state;
create policy "fogli_own_select" on public.fogli_state for select using (auth.uid() = user_id);
create policy "fogli_own_insert" on public.fogli_state for insert with check (auth.uid() = user_id);
create policy "fogli_own_update" on public.fogli_state for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "fogli_own_delete" on public.fogli_state for delete using (auth.uid() = user_id);

-- 2) Dispositivi iscritti alle notifiche
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  tz text not null default 'Europe/Rome',
  hb int not null default 9,
  hd int not null default 8,
  created_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists "push_own_select" on public.push_subs;
drop policy if exists "push_own_insert" on public.push_subs;
drop policy if exists "push_own_update" on public.push_subs;
drop policy if exists "push_own_delete" on public.push_subs;
create policy "push_own_select" on public.push_subs for select using (auth.uid() = user_id);
create policy "push_own_insert" on public.push_subs for insert with check (auth.uid() = user_id);
create policy "push_own_update" on public.push_subs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "push_own_delete" on public.push_subs for delete using (auth.uid() = user_id);

-- 3) Registro dei promemoria gia inviati (usato solo dal server)
create table if not exists public.reminders_sent (
  user_id uuid not null,
  item_id text not null,
  kind text not null,
  at bigint not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, item_id, kind, at)
);
alter table public.reminders_sent enable row level security;

-- 4) Invio programmato: ogni minuto richiama la funzione "send-reminders"
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('plaka-reminders') where exists (select 1 from cron.job where jobname = 'plaka-reminders');
select cron.schedule(
  'plaka-reminders',
  '* * * * *',
  $$ select net.http_post(
       url := 'https://__PROJECT_REF__.supabase.co/functions/v1/send-reminders',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer __ANON_KEY__',
         'x-cron-secret', '__CRON_SECRET__'
       ),
       body := '{}'::jsonb
     ) $$
);

-- permessi sulle tabelle (i progetti nuovi non li danno in automatico)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.fogli_state to authenticated;
grant select, insert, update, delete on public.push_subs to authenticated;
grant all on public.fogli_state, public.push_subs, public.reminders_sent to service_role;
