-- CRM Estética Vela-Segalà · módulos: categorías, expediente y fotos, bonos, cobros y caja,
-- comisiones, inventario, plantillas de WhatsApp, ajustes generales, lista de espera y estadísticas.

-- ─────────────────────────────────────────────
-- Categorías de clientas (Oro, Plata, Bronce… las crea la clínica)
-- ─────────────────────────────────────────────
create table public.client_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  color       text not null default '#c9a882',
  description text,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.clients add column category_id uuid references public.client_categories(id) on delete set null;
alter table public.clients add column last_visit_at timestamptz;
create index clients_last_visit_idx on public.clients (last_visit_at);
create index clients_birthday_idx on public.clients (extract(month from birth_date), extract(day from birth_date));

-- Indicaciones antes y después de cada tratamiento + comisión
alter table public.services add column pre_instructions  text;
alter table public.services add column post_instructions text;
alter table public.services add column commission_pct numeric(5,2) check (commission_pct between 0 and 100);
alter table public.staff    add column commission_pct numeric(5,2) not null default 0 check (commission_pct between 0 and 100);

alter table public.appointments add column completed_at timestamptz;
alter table public.appointments add column stock_consumed_at timestamptz;

-- Más tipos de mensaje
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in
  ('confirmation','reminder','reply','free','cancellation','pre','post','birthday','reactivation','followup','campaign'));
alter table public.messages add column sent_by uuid references public.staff(id) on delete set null;
alter table public.messages add column channel text not null default 'api' check (channel in ('api','manual'));

-- ─────────────────────────────────────────────
-- Expediente: cada visita con parámetros, indicaciones y fotos
-- ─────────────────────────────────────────────
create table public.treatment_records (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.clients(id) on delete cascade,
  appointment_id uuid unique references public.appointments(id) on delete set null,
  service_id     uuid references public.services(id) on delete set null,
  staff_id       uuid references public.staff(id) on delete set null,
  performed_at   timestamptz not null default now(),
  zone           text,          -- zona tratada
  parameters     text,          -- parámetros de la máquina (fluencia, pulso, potencia…)
  products_used  text,
  notes          text,          -- evolución, reacciones
  aftercare      text,          -- indicaciones que se dan a la clienta
  created_by     uuid default auth.uid() references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index treatment_records_client_idx on public.treatment_records (client_id, performed_at desc);

create table public.client_photos (
  id            uuid primary key default gen_random_uuid(),
  client_id     uuid not null references public.clients(id) on delete cascade,
  record_id     uuid references public.treatment_records(id) on delete set null,
  storage_path  text not null unique,   -- ruta en el almacén privado «fotos»
  kind          text not null default 'antes' check (kind in ('antes','despues','otra')),
  taken_at      timestamptz not null default now(),
  caption       text,
  created_by    uuid default auth.uid() references public.staff(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index client_photos_client_idx on public.client_photos (client_id, taken_at desc);

-- ─────────────────────────────────────────────
-- Bonos de sesiones
-- ─────────────────────────────────────────────
create table public.package_types (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  service_id     uuid references public.services(id) on delete set null,
  sessions       int not null check (sessions > 0),
  price          numeric(10,2),
  validity_days  int check (validity_days > 0),
  active         boolean not null default true,
  created_at     timestamptz not null default now()
);

create table public.client_packages (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references public.clients(id) on delete cascade,
  package_type_id  uuid references public.package_types(id) on delete set null,
  name             text not null,
  service_id       uuid references public.services(id) on delete set null,
  sessions_total   int not null check (sessions_total > 0),
  sessions_used    int not null default 0,
  price            numeric(10,2),
  purchased_at     timestamptz not null default now(),
  expires_at       date,
  status           text not null default 'active' check (status in ('active','finished','expired','cancelled')),
  notes            text,
  created_by       uuid default auth.uid() references public.staff(id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint client_packages_sessions_ok check (sessions_used between 0 and sessions_total)
);
create index client_packages_client_idx on public.client_packages (client_id);

create table public.package_uses (
  id                 uuid primary key default gen_random_uuid(),
  client_package_id  uuid not null references public.client_packages(id) on delete cascade,
  appointment_id     uuid unique references public.appointments(id) on delete set null,
  used_at            timestamptz not null default now(),
  created_by         uuid default auth.uid() references public.staff(id) on delete set null
);

create or replace function public.package_use_guard() returns trigger
language plpgsql set search_path = public as $$
declare p public.client_packages;
begin
  select * into p from public.client_packages where id = new.client_package_id for update;
  if p.status in ('cancelled','expired') or (p.expires_at is not null and p.expires_at < current_date) then
    raise exception 'Este bono está caducado o cancelado' using errcode = 'P0001';
  end if;
  if p.sessions_used >= p.sessions_total then
    raise exception 'Este bono ya no tiene sesiones' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger package_uses_guard before insert on public.package_uses
  for each row execute function public.package_use_guard();

create or replace function public.package_recount() returns trigger
language plpgsql security definer set search_path = public as $$
declare pid uuid := coalesce(new.client_package_id, old.client_package_id);
begin
  update public.client_packages p
     set sessions_used = (select count(*) from public.package_uses u where u.client_package_id = pid),
         status = case
           when p.status in ('cancelled','expired') then p.status
           when (select count(*) from public.package_uses u where u.client_package_id = pid) >= p.sessions_total then 'finished'
           else 'active' end
   where p.id = pid;
  return null;
end $$;
create trigger package_uses_recount after insert or delete on public.package_uses
  for each row execute function public.package_recount();

-- ─────────────────────────────────────────────
-- Cobros y caja
-- ─────────────────────────────────────────────
create table public.payments (
  id                 uuid primary key default gen_random_uuid(),
  center_id          uuid not null references public.centers(id),
  client_id          uuid references public.clients(id) on delete set null,
  appointment_id     uuid references public.appointments(id) on delete set null,
  client_package_id  uuid references public.client_packages(id) on delete set null,
  concept            text not null,
  amount             numeric(10,2) not null check (amount <> 0),  -- negativo = devolución
  method             text not null check (method in ('efectivo','tarjeta','bizum','transferencia','tarjeta_regalo','otro')),
  paid_at            timestamptz not null default now(),
  staff_id           uuid default auth.uid() references public.staff(id) on delete set null,
  notes              text,
  created_at         timestamptz not null default now()
);
create index payments_paid_idx on public.payments (center_id, paid_at);
create index payments_client_idx on public.payments (client_id);
create index payments_appt_idx on public.payments (appointment_id);

create table public.cash_closings (
  id             uuid primary key default gen_random_uuid(),
  center_id      uuid not null references public.centers(id),
  day            date not null,
  totals         jsonb not null default '{}',
  expected_cash  numeric(10,2) not null default 0,
  counted_cash   numeric(10,2),
  notes          text,
  closed_by      uuid default auth.uid() references public.staff(id) on delete set null,
  closed_at      timestamptz not null default now(),
  unique (center_id, day)
);

-- Una vez cerrada la caja de un día, sus cobros no se pueden tocar
create or replace function public.payments_closed_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') and exists (
    select 1 from public.cash_closings c
    where c.center_id = old.center_id and c.day = (old.paid_at at time zone 'Europe/Madrid')::date
  ) then
    raise exception 'La caja de ese día ya está cerrada' using errcode = 'P0001';
  end if;
  if tg_op in ('INSERT','UPDATE') and exists (
    select 1 from public.cash_closings c
    where c.center_id = new.center_id and c.day = (new.paid_at at time zone 'Europe/Madrid')::date
  ) then
    raise exception 'La caja de ese día ya está cerrada' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger payments_closed before insert or update or delete on public.payments
  for each row execute function public.payments_closed_guard();

-- ─────────────────────────────────────────────
-- Comisiones y liquidaciones
-- ─────────────────────────────────────────────
create table public.commission_settlements (
  id           uuid primary key default gen_random_uuid(),
  staff_id     uuid not null references public.staff(id),
  period_from  date,
  period_to    date,
  amount       numeric(10,2) not null,
  paid_at      timestamptz not null default now(),
  notes        text,
  created_by   uuid default auth.uid() references public.staff(id) on delete set null
);

create table public.commission_entries (
  id              uuid primary key default gen_random_uuid(),
  appointment_id  uuid not null unique references public.appointments(id) on delete cascade,
  staff_id        uuid not null references public.staff(id),
  base_amount     numeric(10,2) not null,
  pct             numeric(5,2) not null,
  amount          numeric(10,2) not null,
  earned_at       timestamptz not null,
  settlement_id   uuid references public.commission_settlements(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index commission_entries_staff_idx on public.commission_entries (staff_id, earned_at);

-- ─────────────────────────────────────────────
-- Inventario
-- ─────────────────────────────────────────────
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  sku         text,
  category    text not null default 'General',
  sale_price  numeric(10,2),
  cost        numeric(10,2),
  stock       numeric(12,2) not null default 0,
  min_stock   numeric(12,2) not null default 0,
  unit        text not null default 'ud',
  for_sale    boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.stock_moves (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references public.products(id) on delete cascade,
  qty             numeric(12,2) not null check (qty <> 0),
  reason          text not null check (reason in ('compra','venta','uso','ajuste','devolucion')),
  appointment_id  uuid references public.appointments(id) on delete set null,
  notes           text,
  created_by      uuid default auth.uid() references public.staff(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index stock_moves_product_idx on public.stock_moves (product_id, created_at desc);

create or replace function public.apply_stock_move() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.products set stock = stock + new.qty where id = new.product_id;
  return null;
end $$;
create trigger stock_moves_apply after insert on public.stock_moves
  for each row execute function public.apply_stock_move();

-- Productos que gasta cada tratamiento (se descuentan solos al marcar la cita como realizada)
create table public.service_products (
  service_id  uuid not null references public.services(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  qty         numeric(12,2) not null check (qty > 0),
  primary key (service_id, product_id)
);

-- ─────────────────────────────────────────────
-- Al marcar una cita como realizada: comisión, stock y última visita
-- ─────────────────────────────────────────────
create or replace function public.on_appointment_done() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'completed' and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    new.completed_at := coalesce(new.completed_at, now());
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;
  return new;
end $$;
create trigger appointments_done_stamp before insert or update of status on public.appointments
  for each row execute function public.on_appointment_done();

create or replace function public.after_appointment_done() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_pct numeric;
  sp record;
begin
  -- Comisión
  if new.status = 'completed' and new.staff_id is not null and coalesce(new.price, 0) > 0 then
    select coalesce(s.commission_pct, st.commission_pct, 0) into v_pct
      from public.staff st left join public.services s on s.id = new.service_id
     where st.id = new.staff_id;
    if coalesce(v_pct, 0) > 0 then
      insert into public.commission_entries (appointment_id, staff_id, base_amount, pct, amount, earned_at)
      values (new.id, new.staff_id, new.price, v_pct, round(new.price * v_pct / 100, 2), coalesce(new.completed_at, now()))
      on conflict (appointment_id) do update
        set staff_id = excluded.staff_id, base_amount = excluded.base_amount, pct = excluded.pct,
            amount = excluded.amount, earned_at = excluded.earned_at
        where public.commission_entries.settlement_id is null;
    else
      delete from public.commission_entries where appointment_id = new.id and settlement_id is null;
    end if;
  else
    delete from public.commission_entries where appointment_id = new.id and settlement_id is null;
  end if;

  -- Stock: descontar una vez al realizarse; devolver si se deshace
  if new.status = 'completed' and new.stock_consumed_at is null and new.service_id is not null then
    for sp in select * from public.service_products where service_id = new.service_id loop
      insert into public.stock_moves (product_id, qty, reason, appointment_id, notes)
      values (sp.product_id, -sp.qty, 'uso', new.id, 'Consumo automático del tratamiento');
    end loop;
    update public.appointments set stock_consumed_at = now() where id = new.id;
  elsif new.status <> 'completed' and new.stock_consumed_at is not null then
    insert into public.stock_moves (product_id, qty, reason, appointment_id, notes)
    select m.product_id, -sum(m.qty), 'ajuste', new.id, 'Cita ya no realizada: se devuelve el consumo'
      from public.stock_moves m
     where m.appointment_id = new.id and m.reason in ('uso','ajuste')
     group by m.product_id
    having sum(m.qty) <> 0;
    update public.appointments set stock_consumed_at = null where id = new.id;
  end if;

  -- Última visita de la clienta
  if new.status = 'completed' then
    update public.clients c set last_visit_at = greatest(coalesce(c.last_visit_at, new.starts_at), new.starts_at)
     where c.id = new.client_id;
  elsif tg_op = 'UPDATE' and old.status = 'completed' then
    update public.clients c set last_visit_at = (
      select max(starts_at) from public.appointments a where a.client_id = new.client_id and a.status = 'completed'
    ) where c.id = new.client_id;
  end if;
  return null;
end $$;
create trigger appointments_done after insert or update of status, staff_id, price, service_id on public.appointments
  for each row execute function public.after_appointment_done();

-- ─────────────────────────────────────────────
-- Plantillas de mensajes y ajustes generales
-- ─────────────────────────────────────────────
create table public.message_templates (
  id             uuid primary key default gen_random_uuid(),
  key            text not null unique,
  name           text not null,
  body           text not null,        -- {nombre} {tratamiento} {centro} {dia} {hora} {indicaciones}
  meta_template  text,                 -- plantilla aprobada en Meta, para envío automático
  auto           boolean not null default false,
  active         boolean not null default true,
  updated_at     timestamptz not null default now()
);

insert into public.message_templates (key, name, body) values
  ('pre',          'Indicaciones antes del tratamiento', 'Hola {nombre}, mañana tienes {tratamiento} a las {hora}. Para prepararte: {indicaciones}'),
  ('post',         'Indicaciones después del tratamiento', 'Hola {nombre}, gracias por venir. Después de {tratamiento} recuerda: {indicaciones}. Cualquier duda, escríbenos.'),
  ('followup',     'Seguimiento', 'Hola {nombre}, ¿qué tal te encuentras después de {tratamiento}? Nos encantará saber cómo te sienta.'),
  ('birthday',     'Felicitación de cumpleaños', '¡Feliz cumpleaños, {nombre}! 🎉 Todo el equipo de {centro} te desea un día precioso.'),
  ('reactivation', 'Reactivación', 'Hola {nombre}, hace tiempo que no te vemos por {centro}. ¿Te reservamos una cita? Responde a este mensaje y te buscamos hueco.');

create table public.app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('brand', '{"name":"Estética Vela-Segalà","color":"#c9a882"}'),
  ('crm',   '{"inactive_days":90,"followup_days":2}');

-- ─────────────────────────────────────────────
-- Lista de espera
-- ─────────────────────────────────────────────
create table public.waitlist (
  id           uuid primary key default gen_random_uuid(),
  client_id    uuid not null references public.clients(id) on delete cascade,
  center_id    uuid references public.centers(id) on delete cascade,
  service_id   uuid references public.services(id) on delete set null,
  preferences  text,
  status       text not null default 'waiting' check (status in ('waiting','booked','discarded')),
  created_by   uuid default auth.uid() references public.staff(id) on delete set null,
  created_at   timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- Registro de cambios en lo sensible
-- ─────────────────────────────────────────────
create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
  diff jsonb;
  keyname text := case when tg_table_name = 'client_health' then 'client_id' else 'id' end;
begin
  if tg_op = 'DELETE' then
    rid := to_jsonb(old) ->> keyname; diff := to_jsonb(old);
  elsif tg_op = 'INSERT' then
    rid := to_jsonb(new) ->> keyname; diff := to_jsonb(new);
  else
    rid := to_jsonb(new) ->> keyname;
    select jsonb_object_agg(n.key, jsonb_build_object('antes', o.value, 'despues', n.value))
      into diff
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value and n.key <> 'updated_at';
    if diff is null then return new; end if;
  end if;
  -- en datos clínicos se registra qué campos cambiaron, no su contenido
  if tg_table_name in ('client_health','treatment_records') then
    diff := (select jsonb_agg(k) from jsonb_object_keys(diff) k);
  end if;
  insert into public.audit_log (actor, table_name, row_id, action, changes)
  values (auth.uid(), tg_table_name, rid, lower(tg_op), diff);
  return coalesce(new, old);
end $$;

create trigger audit_records     after insert or update or delete on public.treatment_records      for each row execute function public.write_audit();
create trigger audit_photos      after insert or update or delete on public.client_photos          for each row execute function public.write_audit();
create trigger audit_packages    after insert or update or delete on public.client_packages        for each row execute function public.write_audit();
create trigger audit_payments    after insert or update or delete on public.payments               for each row execute function public.write_audit();
create trigger audit_closings    after insert or update or delete on public.cash_closings          for each row execute function public.write_audit();
create trigger audit_settlements after insert or update or delete on public.commission_settlements for each row execute function public.write_audit();

create trigger records_touch before update on public.treatment_records for each row execute function public.touch_updated_at();
create trigger templates_touch before update on public.message_templates for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────
-- Permisos
-- ─────────────────────────────────────────────
alter table public.client_categories      enable row level security;
alter table public.treatment_records      enable row level security;
alter table public.client_photos          enable row level security;
alter table public.package_types          enable row level security;
alter table public.client_packages        enable row level security;
alter table public.package_uses           enable row level security;
alter table public.payments               enable row level security;
alter table public.cash_closings          enable row level security;
alter table public.commission_settlements enable row level security;
alter table public.commission_entries     enable row level security;
alter table public.products               enable row level security;
alter table public.stock_moves            enable row level security;
alter table public.service_products       enable row level security;
alter table public.message_templates      enable row level security;
alter table public.app_settings           enable row level security;
alter table public.waitlist               enable row level security;

revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.is_staff(), public.staff_role(), public.is_admin(), public.can_see_health() to authenticated;

-- Configuración: equipo lee, administración escribe
create policy cat_read   on public.client_categories for select to authenticated using (public.is_staff());
create policy cat_write  on public.client_categories for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pkt_read   on public.package_types     for select to authenticated using (public.is_staff());
create policy pkt_write  on public.package_types     for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy prod_read  on public.products          for select to authenticated using (public.is_staff());
create policy prod_write on public.products          for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy sp_read    on public.service_products  for select to authenticated using (public.is_staff());
create policy sp_write   on public.service_products  for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy tpl_read   on public.message_templates for select to authenticated using (public.is_staff());
create policy tpl_write  on public.message_templates for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy set_read   on public.app_settings      for select to authenticated using (public.is_staff());
create policy set_write  on public.app_settings      for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- Expediente y fotos: datos clínicos (admin y profesionales); borrar solo admin
create policy rec_read   on public.treatment_records for select to authenticated using (public.can_see_health());
create policy rec_insert on public.treatment_records for insert to authenticated with check (public.can_see_health());
create policy rec_update on public.treatment_records for update to authenticated using (public.can_see_health()) with check (public.can_see_health());
create policy rec_delete on public.treatment_records for delete to authenticated using (public.is_admin());
create policy ph_read    on public.client_photos     for select to authenticated using (public.can_see_health());
create policy ph_insert  on public.client_photos     for insert to authenticated with check (public.can_see_health());
create policy ph_update  on public.client_photos     for update to authenticated using (public.can_see_health()) with check (public.can_see_health());
create policy ph_delete  on public.client_photos     for delete to authenticated using (public.is_admin());

-- Bonos: el equipo los vende y los consume; borrar solo admin
create policy cp_read    on public.client_packages for select to authenticated using (public.is_staff());
create policy cp_insert  on public.client_packages for insert to authenticated with check (public.is_staff());
create policy cp_update  on public.client_packages for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy cp_delete  on public.client_packages for delete to authenticated using (public.is_admin());
create policy pu_read    on public.package_uses    for select to authenticated using (public.is_staff());
create policy pu_insert  on public.package_uses    for insert to authenticated with check (public.is_staff());
create policy pu_delete  on public.package_uses    for delete to authenticated using (public.is_staff());

-- Cobros: el equipo cobra; corregir o borrar solo admin
create policy pay_read   on public.payments for select to authenticated using (public.is_staff());
create policy pay_insert on public.payments for insert to authenticated with check (public.is_staff());
create policy pay_update on public.payments for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy pay_delete on public.payments for delete to authenticated using (public.is_admin());
create policy cc_read    on public.cash_closings for select to authenticated using (public.is_staff());
create policy cc_insert  on public.cash_closings for insert to authenticated with check (public.is_staff());
create policy cc_delete  on public.cash_closings for delete to authenticated using (public.is_admin());

-- Comisiones: cada profesional ve las suyas; administración todas
create policy ce_read    on public.commission_entries for select to authenticated using (public.is_admin() or staff_id = auth.uid());
create policy ce_update  on public.commission_entries for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy cs_read    on public.commission_settlements for select to authenticated using (public.is_admin() or staff_id = auth.uid());
create policy cs_write   on public.commission_settlements for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- Stock: el equipo registra movimientos; no se editan (se corrige con un ajuste)
create policy sm_read    on public.stock_moves for select to authenticated using (public.is_staff());
create policy sm_insert  on public.stock_moves for insert to authenticated with check (public.is_staff());

create policy wl_all     on public.waitlist for all to authenticated using (public.is_staff()) with check (public.is_staff());

grant select, insert, update, delete on
  public.client_categories, public.treatment_records, public.client_photos, public.package_types,
  public.client_packages, public.package_uses, public.payments, public.cash_closings,
  public.commission_settlements, public.commission_entries, public.products, public.stock_moves,
  public.service_products, public.message_templates, public.app_settings, public.waitlist
to authenticated;

-- ─────────────────────────────────────────────
-- Estadísticas (respetan los permisos de quien las pide)
-- ─────────────────────────────────────────────
create or replace function public.stats_overview(p_from timestamptz, p_to timestamptz, p_center uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  with a as (
    select * from public.appointments
     where center_id = p_center and starts_at >= p_from and starts_at < p_to
  ), p as (
    select * from public.payments
     where center_id = p_center and paid_at >= p_from and paid_at < p_to
  )
  select jsonb_build_object(
    'appointments', (select count(*) from a where status <> 'cancelled'),
    'completed',    (select count(*) from a where status = 'completed'),
    'no_show',      (select count(*) from a where status = 'no_show'),
    'cancelled',    (select count(*) from a where status = 'cancelled'),
    'revenue',      coalesce((select sum(amount) from p), 0),
    'payments',     (select count(*) from p where amount > 0),
    'new_clients',  (select count(*) from public.clients where created_at >= p_from and created_at < p_to),
    'booked_minutes', coalesce((select sum(extract(epoch from (ends_at - starts_at)) / 60) from a where status not in ('cancelled','no_show')), 0),
    'by_source',    coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from a where status <> 'cancelled' group by source) x), '{}'),
    'by_method',    coalesce((select jsonb_object_agg(method, t) from (select method, sum(amount) t from p group by method) x), '{}'),
    'by_service',   coalesce((select jsonb_agg(x order by x.n desc) from (
                      select coalesce(s.name, 'Sin tratamiento') as name, count(*) n, coalesce(sum(a.price) filter (where a.status = 'completed'), 0) as revenue
                        from a left join public.services s on s.id = a.service_id
                       where a.status <> 'cancelled' group by 1) x), '[]'),
    'by_staff',     coalesce((select jsonb_agg(x order by x.n desc) from (
                      select coalesce(st.full_name, 'Sin asignar') as name, count(*) n,
                             coalesce(sum(a.price) filter (where a.status = 'completed'), 0) as revenue,
                             count(*) filter (where a.status = 'no_show') as no_show
                        from a left join public.staff st on st.id = a.staff_id
                       where a.status <> 'cancelled' group by 1) x), '[]'),
    'by_room',      coalesce((select jsonb_object_agg(coalesce(room_id::text, 'none'), m) from (
                      select room_id, sum(extract(epoch from (ends_at - starts_at)) / 60) m
                        from a where status not in ('cancelled','no_show') group by room_id) x), '{}'),
    'by_day',       coalesce((select jsonb_agg(x order by x.day) from (
                      select (paid_at at time zone 'Europe/Madrid')::date as day, sum(amount) as revenue from p group by 1) x), '[]')
  );
$$;
grant execute on function public.stats_overview(timestamptz, timestamptz, uuid) to authenticated;

-- Anotar un mensaje enviado a mano desde WhatsApp (centro de recordatorios)
create or replace function public.log_manual_message(p_client uuid, p_appointment uuid, p_kind text, p_body text, p_phone text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_staff() then raise exception 'No autorizado' using errcode = '42501'; end if;
  insert into public.messages (client_id, appointment_id, direction, kind, phone, body, status, channel, sent_by)
  values (p_client, p_appointment, 'out', p_kind, p_phone, p_body, 'sent', 'manual', auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.log_manual_message(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.log_manual_message(uuid, uuid, text, text, text) to authenticated;
