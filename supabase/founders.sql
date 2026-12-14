-- Soci fondatori: i primi 100 iscritti hanno Pro gratis per 3 mesi
create table if not exists public.billing_founders (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seat int not null unique check (seat >= 1),
  created_at timestamptz not null default now()
);
alter table public.billing_founders enable row level security;
revoke all on public.billing_founders from anon, authenticated;
grant all on public.billing_founders to service_role;

create or replace function public.claim_founder(p_uid uuid, p_max int default 100)
returns json language plpgsql security definer set search_path = public as $$
declare r record; n int;
begin
  select seat, created_at into r from billing_founders where user_id = p_uid;
  if found then return json_build_object('seat', r.seat, 'at', r.created_at); end if;
  perform pg_advisory_xact_lock(7426001);
  select count(*) into n from billing_founders;
  if n >= p_max then return null; end if;
  insert into billing_founders(user_id, seat) values (p_uid, n + 1) returning seat, created_at into r;
  return json_build_object('seat', r.seat, 'at', r.created_at);
end $$;
revoke execute on function public.claim_founder(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_founder(uuid, int) to service_role;

select (select count(*) from billing_founders) as soci, 100 - (select count(*) from billing_founders) as posti_rimasti;
