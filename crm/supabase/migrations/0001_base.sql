-- CRM Estética Vela-Segalà · esquema base
-- Centros, cabinas, máquinas, servicios, equipo, clientas, citas sin solapes,
-- mensajes de WhatsApp y registro de cambios. Todo protegido por usuario (RLS).

create extension if not exists btree_gist;

-- ─────────────────────────────────────────────
-- Equipo y permisos
-- ─────────────────────────────────────────────
create table public.staff (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null,
  email       text,
  role        text not null default 'recepcion'
                check (role in ('admin', 'recepcion', 'profesional')),
  color       text not null default '#c9a882',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ¿La persona conectada es del equipo y está activa?
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where id = auth.uid() and active);
$$;

create or replace function public.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.staff where id = auth.uid() and active;
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role() = 'admin', false);
$$;

-- Quien ve datos de salud: admin y profesionales (recepción no)
create or replace function public.can_see_health() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role() in ('admin', 'profesional'), false);
$$;

-- ─────────────────────────────────────────────
-- Centros, cabinas, máquinas, servicios
-- ─────────────────────────────────────────────
create table public.centers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  address     text,
  phone       text,
  timezone    text not null default 'Europe/Madrid',
  -- horario: {"1":[["09:00","14:00"],["16:00","20:30"]], ... } (1 = lunes … 7 = domingo)
  opening_hours jsonb not null default '{"1":[["09:00","20:30"]],"2":[["09:00","20:30"]],"3":[["09:00","20:30"]],"4":[["09:00","20:30"]],"5":[["09:00","20:30"]]}',
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  name        text not null,
  sort_order  int not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.machines (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  name        text not null,
  notes       text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.services (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  category      text not null default 'General',
  duration_min  int not null default 60 check (duration_min between 5 and 600),
  price         numeric(10,2),
  machine_id    uuid references public.machines(id) on delete set null,
  color         text not null default '#c9a882',
  booksy_service_id text,
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- Clientas
-- ─────────────────────────────────────────────
create table public.clients (
  id                   uuid primary key default gen_random_uuid(),
  full_name            text not null,
  phone                text,            -- formato internacional, p. ej. +34600111222
  email                text,
  birth_date           date,
  source               text not null default 'recepcion'
                         check (source in ('recepcion','telefono','whatsapp','web','booksy','instagram','presencial','google','otro')),
  notes                text,
  whatsapp_opt_in      boolean not null default true,  -- avisos de sus citas
  marketing_opt_in     boolean not null default false, -- promociones
  privacy_accepted_at  timestamptz,
  archived             boolean not null default false,
  created_by           uuid default auth.uid() references public.staff(id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index clients_name_idx  on public.clients (lower(full_name));
create unique index clients_phone_uniq on public.clients (phone) where phone is not null and not archived;

-- Datos de salud en tabla aparte: solo admin y profesionales
create table public.client_health (
  client_id          uuid primary key references public.clients(id) on delete cascade,
  allergies          text,
  medication         text,
  conditions         text,
  pregnant_or_lactating boolean,
  contraindications  text,
  updated_by         uuid references public.staff(id) on delete set null,
  updated_at         timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- Citas (sin solapes de cabina, máquina ni profesional)
-- ─────────────────────────────────────────────
create table public.appointments (
  id             uuid primary key default gen_random_uuid(),
  center_id      uuid not null references public.centers(id),
  client_id      uuid not null references public.clients(id),
  service_id     uuid references public.services(id) on delete set null,
  staff_id       uuid references public.staff(id) on delete set null,
  room_id        uuid references public.rooms(id) on delete set null,
  machine_id     uuid references public.machines(id) on delete set null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  status         text not null default 'confirmed'
                   check (status in ('pending','confirmed','completed','no_show','cancelled')),
  source         text not null default 'recepcion'
                   check (source in ('recepcion','telefono','whatsapp','web','booksy','instagram','presencial','google','otro')),
  external_ref   text,                 -- id de la reserva en Booksy u otra plataforma
  price          numeric(10,2),
  notes          text,
  confirmation_sent_at timestamptz,
  reminder_sent_at     timestamptz,
  client_confirmed_at  timestamptz,
  cancelled_at   timestamptz,
  cancel_reason  text,
  created_by     uuid default auth.uid() references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint appointments_time_ok check (ends_at > starts_at),
  constraint appointments_room_free exclude using gist
    (room_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (room_id is not null and status not in ('cancelled','no_show')),
  constraint appointments_machine_free exclude using gist
    (machine_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (machine_id is not null and status not in ('cancelled','no_show')),
  constraint appointments_staff_free exclude using gist
    (staff_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (staff_id is not null and status not in ('cancelled','no_show'))
);
create index appointments_starts_idx on public.appointments (starts_at);
create index appointments_client_idx on public.appointments (client_id);
create unique index appointments_external_uniq on public.appointments (source, external_ref) where external_ref is not null;

-- Bloqueos de agenda (vacaciones, formación, máquina en revisión…)
create table public.time_blocks (
  id          uuid primary key default gen_random_uuid(),
  center_id   uuid not null references public.centers(id) on delete cascade,
  staff_id    uuid references public.staff(id) on delete cascade,
  room_id     uuid references public.rooms(id) on delete cascade,
  machine_id  uuid references public.machines(id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null check (ends_at > starts_at),
  reason      text,
  created_by  uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index time_blocks_starts_idx on public.time_blocks (starts_at);

-- Una cita no puede caer encima de un bloqueo de su cabina, máquina o profesional
create or replace function public.check_appointment_blocks() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status in ('cancelled','no_show') then return new; end if;
  if exists (
    select 1 from public.time_blocks b
    where b.center_id = new.center_id
      and tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(new.starts_at, new.ends_at, '[)')
      and (
        (b.staff_id is null and b.room_id is null and b.machine_id is null) -- centro cerrado
        or b.staff_id = new.staff_id
        or b.room_id = new.room_id
        or b.machine_id = new.machine_id
      )
  ) then
    raise exception 'La cita coincide con un bloqueo de agenda' using errcode = 'P0001', hint = 'blocked';
  end if;
  return new;
end $$;

create trigger appointments_blocks
  before insert or update of starts_at, ends_at, staff_id, room_id, machine_id, status, center_id
  on public.appointments for each row execute function public.check_appointment_blocks();

-- ─────────────────────────────────────────────
-- Mensajes de WhatsApp
-- ─────────────────────────────────────────────
create table public.messages (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid references public.clients(id) on delete set null,
  appointment_id uuid references public.appointments(id) on delete set null,
  direction      text not null check (direction in ('out','in')),
  kind           text not null default 'free'
                   check (kind in ('confirmation','reminder','reply','free','cancellation')),
  wa_message_id  text unique,
  phone          text,
  body           text,
  status         text not null default 'queued'
                   check (status in ('queued','sent','delivered','read','failed','received')),
  error          text,
  created_at     timestamptz not null default now()
);
create index messages_client_idx on public.messages (client_id, created_at desc);

-- ─────────────────────────────────────────────
-- Registro de cambios (quién tocó qué y cuándo)
-- ─────────────────────────────────────────────
create table public.audit_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  actor       uuid,
  table_name  text not null,
  row_id      text,
  action      text not null,
  changes     jsonb
);
create index audit_log_row_idx on public.audit_log (table_name, row_id);

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
  diff jsonb;
begin
  if tg_op = 'DELETE' then
    rid := (to_jsonb(old) ->> case when tg_table_name = 'client_health' then 'client_id' else 'id' end);
    diff := to_jsonb(old);
  elsif tg_op = 'INSERT' then
    rid := (to_jsonb(new) ->> case when tg_table_name = 'client_health' then 'client_id' else 'id' end);
    diff := to_jsonb(new);
  else
    rid := (to_jsonb(new) ->> case when tg_table_name = 'client_health' then 'client_id' else 'id' end);
    select jsonb_object_agg(n.key, jsonb_build_object('antes', o.value, 'despues', n.value))
      into diff
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value and n.key <> 'updated_at';
    if diff is null then return new; end if;
  end if;
  -- en datos de salud se registra qué campos cambiaron, no su contenido
  if tg_table_name = 'client_health' then
    diff := (select jsonb_agg(k) from jsonb_object_keys(diff) k);
  end if;
  insert into public.audit_log (actor, table_name, row_id, action, changes)
  values (auth.uid(), tg_table_name, rid, lower(tg_op), diff);
  return coalesce(new, old);
end $$;

create trigger audit_clients      after insert or update or delete on public.clients       for each row execute function public.write_audit();
create trigger audit_health       after insert or update or delete on public.client_health for each row execute function public.write_audit();
create trigger audit_appointments after insert or update or delete on public.appointments  for each row execute function public.write_audit();
create trigger audit_staff        after insert or update or delete on public.staff         for each row execute function public.write_audit();

-- updated_at automático
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger clients_touch      before update on public.clients       for each row execute function public.touch_updated_at();
create or replace function public.touch_health() returns trigger
language plpgsql as $$ begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
create trigger health_touch       before insert or update on public.client_health for each row execute function public.touch_health();
create trigger appointments_touch before update on public.appointments  for each row execute function public.touch_updated_at();

-- Marca de cancelación
create or replace function public.stamp_cancel() returns trigger
language plpgsql as $$
begin
  if new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    new.cancelled_at := now();
  elsif new.status <> 'cancelled' then
    new.cancelled_at := null;
  end if;
  return new;
end $$;
create trigger appointments_cancel before update of status on public.appointments
  for each row execute function public.stamp_cancel();

-- ─────────────────────────────────────────────
-- Seguridad (RLS): nadie de fuera ve nada
-- ─────────────────────────────────────────────
alter table public.staff         enable row level security;
alter table public.centers       enable row level security;
alter table public.rooms         enable row level security;
alter table public.machines      enable row level security;
alter table public.services      enable row level security;
alter table public.clients       enable row level security;
alter table public.client_health enable row level security;
alter table public.appointments  enable row level security;
alter table public.time_blocks   enable row level security;
alter table public.messages      enable row level security;
alter table public.audit_log     enable row level security;

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.is_staff(), public.staff_role(), public.is_admin(), public.can_see_health() to authenticated;

-- Equipo: todos se ven entre sí; solo admin crea/cambia
create policy staff_read  on public.staff for select to authenticated using (public.is_staff() or id = auth.uid());
create policy staff_write on public.staff for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- Configuración: lectura equipo, escritura admin
create policy centers_read   on public.centers  for select to authenticated using (public.is_staff());
create policy centers_write  on public.centers  for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy rooms_read     on public.rooms    for select to authenticated using (public.is_staff());
create policy rooms_write    on public.rooms    for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy machines_read  on public.machines for select to authenticated using (public.is_staff());
create policy machines_write on public.machines for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy services_read  on public.services for select to authenticated using (public.is_staff());
create policy services_write on public.services for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- Clientas: el equipo lee, crea y edita; borrar solo admin
create policy clients_read   on public.clients for select to authenticated using (public.is_staff());
create policy clients_insert on public.clients for insert to authenticated with check (public.is_staff());
create policy clients_update on public.clients for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy clients_delete on public.clients for delete to authenticated using (public.is_admin());

-- Salud: solo admin y profesionales
create policy health_all on public.client_health for all to authenticated
  using (public.can_see_health()) with check (public.can_see_health());

-- Citas y bloqueos: equipo
create policy appts_read   on public.appointments for select to authenticated using (public.is_staff());
create policy appts_insert on public.appointments for insert to authenticated with check (public.is_staff());
create policy appts_update on public.appointments for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy appts_delete on public.appointments for delete to authenticated using (public.is_admin());
create policy blocks_all   on public.time_blocks  for all    to authenticated using (public.is_staff()) with check (public.is_staff());

-- Mensajes: el equipo los lee; los escribe el servidor (clave de servicio)
create policy messages_read on public.messages for select to authenticated using (public.is_staff());

-- Registro: solo admin lo lee; nadie lo edita
create policy audit_read on public.audit_log for select to authenticated using (public.is_admin());

grant select, insert, update, delete on public.staff, public.centers, public.rooms, public.machines,
  public.services, public.clients, public.client_health, public.appointments, public.time_blocks to authenticated;
grant select on public.messages, public.audit_log to authenticated;
