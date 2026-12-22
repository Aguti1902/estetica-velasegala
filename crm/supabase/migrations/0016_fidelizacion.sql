-- ═════════════════════════════════════════════════════════════
-- Fidelización
--   · Lista de espera: si alguien cancela, se ofrece el hueco por WhatsApp a quien esperaba ese tratamiento
--   · Retoque: cada tratamiento puede tener «volver a los X días» y se le recuerda a la clienta
--   · Valoración de la visita (1 a 5): a quien pone 4 o 5 se le pide reseña en Google;
--     a quien pone 3 o menos, la conversación pasa a recepción para llamarla
--   · Clientas en riesgo: las que tardan bastante más de lo que suelen en volver
-- ═════════════════════════════════════════════════════════════

alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in
  ('confirmation','reminder','reply','free','cancellation','pre','post','birthday','reactivation','followup','campaign','waitlist','recall','review'));

alter table public.services add column recall_days int check (recall_days between 7 and 730);
alter table public.centers  add column review_url text check (review_url is null or review_url ~ '^https://');

alter table public.waitlist
  add column offered_at timestamptz,
  add column offered_appointment_id uuid references public.appointments(id) on delete set null;

create table public.visit_ratings (
  id              uuid primary key default gen_random_uuid(),
  center_id       uuid not null references public.centers(id) on delete cascade,
  client_id       uuid not null references public.clients(id) on delete cascade,
  appointment_id  uuid references public.appointments(id) on delete set null,
  rating          int not null check (rating between 1 and 5),
  comment         text,
  review_asked    boolean not null default false,
  created_at      timestamptz not null default now()
);
create index visit_ratings_center_idx on public.visit_ratings (center_id, created_at desc);
alter table public.visit_ratings enable row level security;
create policy vr_read on public.visit_ratings for select to authenticated using (public.in_center(center_id));
grant select on public.visit_ratings to authenticated;

-- Clientas que tardan en volver más de lo que suelen (con al menos 3 visitas y sin cita pendiente)
create or replace function public.clients_at_risk(p_center uuid, p_limit int default 50)
returns table (client_id uuid, full_name text, phone text, visits int, every_days int, last_visit date, days_since int, expected date, marketing_opt_in boolean)
language sql stable security definer set search_path = public as $$
  with v as (
    select a.client_id, (a.starts_at at time zone 'Europe/Madrid')::date as d
      from public.appointments a
     where a.center_id = p_center and a.status = 'completed'
     group by 1, 2
  ), g as (
    select client_id, count(*)::int as visits, max(d) as last_visit,
           ((max(d) - min(d))::numeric / nullif(count(*) - 1, 0)) as every_days
      from v group by client_id having count(*) >= 3
  )
  select c.id, c.full_name, c.phone, g.visits, round(g.every_days)::int, g.last_visit,
         ((now() at time zone 'Europe/Madrid')::date - g.last_visit), g.last_visit + round(g.every_days)::int, c.marketing_opt_in
    from g join public.clients c on c.id = g.client_id
   where (public.in_center(p_center) or current_setting('role', true) = 'service_role') and not c.archived and g.every_days >= 7
     and (now() at time zone 'Europe/Madrid')::date - g.last_visit > greatest(30, g.every_days * 1.5)
     and not exists (select 1 from public.appointments f where f.client_id = c.id and f.status in ('pending', 'confirmed') and f.starts_at > now())
   order by ((now() at time zone 'Europe/Madrid')::date - g.last_visit) / g.every_days desc
   limit p_limit
$$;
revoke execute on function public.clients_at_risk(uuid, int) from public, anon;
grant execute on function public.clients_at_risk(uuid, int) to authenticated, service_role;
