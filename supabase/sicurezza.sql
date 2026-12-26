-- Giornex: rinforzo di sicurezza (si puo rilanciare senza danni)
-- 1) nessuna tabella raggiungibile senza account; quelle interne solo dal server
revoke all on all tables in schema public from anon;
revoke all on public.billing_customers, public.billing_subs, public.billing_comp, public.billing_founders, public.billing_pending,
  public.app_admins, public.app_days, public.app_news, public.site_visits, public.reminders_sent from authenticated;
revoke insert, update, delete on public.quotes_pub from authenticated;
alter table public.billing_pending enable row level security;
alter table public.site_visits enable row level security;
alter default privileges in schema public revoke all on tables from anon;

-- 2) uso giornaliero dell'assistente
create table if not exists public.ai_days (
  user_id uuid not null references auth.users(id) on delete cascade, day date not null default current_date, n int not null default 0,
  primary key (user_id, day));
alter table public.ai_days enable row level security;
revoke all on public.ai_days from anon, authenticated;
grant all on public.ai_days to service_role;
create or replace function public.ai_hit(p_uid uuid) returns int language sql security definer set search_path = public as $$
  insert into ai_days(user_id, day, n) values (p_uid, current_date, 1) on conflict (user_id, day) do update set n = ai_days.n + 1 returning n $$;
revoke execute on function public.ai_hit(uuid) from public, anon, authenticated;
grant execute on function public.ai_hit(uuid) to service_role;

-- 3) dispositivi per notifiche: solo servizi veri, valori sensati
alter table public.push_subs drop constraint if exists push_subs_ok;
alter table public.push_subs add constraint push_subs_ok check (
  endpoint ~ '^https://(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))/' and length(endpoint) < 2000
  and length(p256dh) < 200 and length(auth) < 100 and length(tz) < 60 and hb between 0 and 23 and hd between 0 and 23) not valid;

-- 4) un account non puo riempire il database (l'app salva al massimo circa 2,5 MB)
alter table public.fogli_state drop constraint if exists fogli_state_size;
alter table public.fogli_state add constraint fogli_state_size check (octet_length(data::text) < 12000000) not valid;

select c.relname as tabella, c.relrowsecurity as protetta from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1;
