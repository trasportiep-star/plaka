-- Visite del sito giornex.com (statistiche senza profilazione: niente IP, solo citta stimata)
create table if not exists public.site_visits (
  id text primary key,
  started_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  entry text,
  path text,
  src text,
  ref text,
  dev text,
  city text,
  reg text,
  lat real,
  lon real,
  pages int not null default 1
);
create index if not exists site_visits_started on public.site_visits (started_at);
create index if not exists site_visits_seen on public.site_visits (last_seen);
alter table public.site_visits enable row level security;
-- nessuna regola di accesso: legge e scrive solo il server
grant all on public.site_visits to service_role;
