-- ═════════════════════════════════════════════════════════════
-- Dos clínicas independientes en el mismo CRM
--   Estética Segalà (Viladecans) y Estética Vela (Sant Celoni)
--
--   · Cada clínica tiene sus clientas, su catálogo, su stock, sus bonos,
--     sus tarjetas regalo, sus plantillas, sus ajustes y su marca.
--   · Cada persona del equipo está asignada a una clínica o a las dos.
--   · Gerencia ve y gestiona las dos.
--   · La base de datos impide mezclar datos de una clínica con la otra.
-- ═════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- Clínicas: marca, web y WhatsApp de cada una
-- ─────────────────────────────────────────────
alter table public.centers
  add column slug            text unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  add column brand           jsonb not null default '{}',   -- {name, logo, logo_light, symbol, symbol_light, accent, accent_2, ink}
  add column domains         text[] not null default '{}',  -- p. ej. {crm.esteticavela.com}
  add column website         text,
  add column email           text,
  add column legal_name      text,
  add column tax_id          text,
  add column wa_phone_id     text,                          -- número de WhatsApp de la clínica en Meta (no es secreto)
  add column booking_enabled boolean not null default false,
  add column booking_rules   jsonb not null default '{"min_notice_minutes":120,"max_days_ahead":60,"slot_step_minutes":15}';

-- ─────────────────────────────────────────────
-- Equipo: a qué clínicas pertenece cada persona
-- ─────────────────────────────────────────────
alter table public.staff add column is_manager boolean not null default false;  -- gerencia: ve las dos clínicas

create table public.staff_centers (
  staff_id   uuid not null references public.staff(id) on delete cascade,
  center_id  uuid not null references public.centers(id) on delete cascade,
  primary key (staff_id, center_id)
);
create index staff_centers_center_idx on public.staff_centers (center_id);

-- Quien ya estaba en el equipo pasa a pertenecer a todas las clínicas que existan
insert into public.staff_centers (staff_id, center_id)
select s.id, c.id from public.staff s cross join public.centers c on conflict do nothing;

-- ─────────────────────────────────────────────
-- Funciones de permisos por clínica
-- ─────────────────────────────────────────────
create or replace function public.is_manager() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where id = auth.uid() and active and is_manager);
$$;

-- ¿La persona conectada trabaja en esta clínica?
create or replace function public.in_center(p_center uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_center is not null and exists (
    select 1 from public.staff s
     where s.id = auth.uid() and s.active
       and (s.is_manager or exists (select 1 from public.staff_centers sc where sc.staff_id = s.id and sc.center_id = p_center))
  );
$$;

-- ¿Es administración de esta clínica?
create or replace function public.admin_in(p_center uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and public.in_center(p_center);
$$;

-- Clínica por defecto: la única de la persona (si solo tiene una); si no, hay que indicarla
create or replace function public.default_center() returns uuid
language sql stable security definer set search_path = public as $$
  select case when count(*) = 1 then min(center_id::text)::uuid end
    from public.staff_centers where staff_id = auth.uid();
$$;

create or replace function public.my_centers() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.centers c where public.in_center(c.id);
$$;

-- ─────────────────────────────────────────────
-- Cada dato, con su clínica
-- ─────────────────────────────────────────────
-- Si ya había datos (no debería en una instalación nueva), van a la primera clínica creada
do $$
declare first_center uuid := (select id from public.centers order by created_at limit 1);
begin
  perform set_config('crm.first_center', coalesce(first_center::text, ''), false);
end $$;

create or replace function pg_temp.fc() returns uuid language sql as $$ select nullif(current_setting('crm.first_center', true), '')::uuid $$;

alter table public.clients            add column center_id uuid references public.centers(id) on delete restrict;
alter table public.client_categories  add column center_id uuid references public.centers(id) on delete cascade;
alter table public.services           add column center_id uuid references public.centers(id) on delete cascade;
alter table public.products           add column center_id uuid references public.centers(id) on delete cascade;
alter table public.package_types      add column center_id uuid references public.centers(id) on delete cascade;
alter table public.gift_cards         add column center_id uuid references public.centers(id) on delete restrict;
alter table public.commission_settlements add column center_id uuid references public.centers(id) on delete restrict;
alter table public.messages           add column center_id uuid references public.centers(id) on delete cascade;
alter table public.audit_log          add column center_id uuid references public.centers(id) on delete set null;
alter table public.message_templates  add column center_id uuid references public.centers(id) on delete cascade;  -- null = modelo por defecto
alter table public.app_settings       add column center_id uuid references public.centers(id) on delete cascade;  -- null = valor por defecto

update public.clients            set center_id = pg_temp.fc() where center_id is null;
update public.client_categories  set center_id = pg_temp.fc() where center_id is null;
update public.services           set center_id = pg_temp.fc() where center_id is null;
update public.products           set center_id = pg_temp.fc() where center_id is null;
update public.package_types      set center_id = pg_temp.fc() where center_id is null;
update public.gift_cards g       set center_id = coalesce((select t.center_id from public.tickets t where t.id = g.ticket_id), pg_temp.fc()) where center_id is null;
update public.commission_settlements set center_id = pg_temp.fc() where center_id is null;
update public.messages m         set center_id = coalesce((select a.center_id from public.appointments a where a.id = m.appointment_id), pg_temp.fc()) where center_id is null;
update public.waitlist           set center_id = coalesce(center_id, pg_temp.fc());

alter table public.clients            alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.client_categories  alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.services           alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.products           alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.package_types      alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.gift_cards         alter column center_id set not null;
alter table public.commission_settlements alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.messages           alter column center_id set not null;
alter table public.waitlist           alter column center_id set default public.default_center(), alter column center_id set not null;
alter table public.appointments       alter column center_id set default public.default_center();
alter table public.time_blocks        alter column center_id set default public.default_center();
alter table public.rooms              alter column center_id set default public.default_center();
alter table public.machines           alter column center_id set default public.default_center();
alter table public.payments           alter column center_id set default public.default_center();
alter table public.cash_closings      alter column center_id set default public.default_center();

create index clients_center_idx    on public.clients (center_id, full_name);
create index services_center_idx   on public.services (center_id);
create index products_center_idx   on public.products (center_id);
create index gift_cards_center_idx on public.gift_cards (center_id, issued_at desc);
create index messages_center_idx   on public.messages (center_id, created_at desc);

-- El teléfono de una clienta no se repite dentro de la misma clínica (sí entre clínicas)
drop index public.clients_phone_uniq;
create unique index clients_phone_uniq on public.clients (center_id, phone) where phone is not null and not archived;

-- Plantillas y ajustes: una copia por clínica; las de center_id vacío son el modelo
alter table public.message_templates drop constraint message_templates_key_key;
create unique index message_templates_center_key on public.message_templates (center_id, key) nulls not distinct;

alter table public.app_settings drop constraint app_settings_pkey;
alter table public.app_settings add column id uuid not null default gen_random_uuid() primary key;
alter table public.app_settings add constraint app_settings_center_key unique nulls not distinct (center_id, key);

-- Al crear una clínica, recibe sus plantillas y ajustes a partir del modelo
create or replace function public.seed_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.message_templates (center_id, key, name, body, meta_template, auto, active)
  select new.id, key, name, body, meta_template, auto, active from public.message_templates where center_id is null
  on conflict do nothing;
  insert into public.app_settings (center_id, key, value)
  select new.id, key, value from public.app_settings where center_id is null
  on conflict do nothing;
  return null;
end $$;
create trigger centers_seed after insert on public.centers for each row execute function public.seed_center();

-- Clínicas que ya existían
insert into public.message_templates (center_id, key, name, body, meta_template, auto, active)
select c.id, t.key, t.name, t.body, t.meta_template, t.auto, t.active
  from public.centers c cross join public.message_templates t where t.center_id is null
on conflict do nothing;
insert into public.app_settings (center_id, key, value)
select c.id, s.key, s.value from public.centers c cross join public.app_settings s where s.center_id is null
on conflict do nothing;

-- ─────────────────────────────────────────────
-- ¿De qué clínica es…? (para tablas que cuelgan de otra)
-- ─────────────────────────────────────────────
create or replace function public.client_center(p_client uuid) returns uuid
language sql stable security definer set search_path = public as $$ select center_id from public.clients where id = p_client $$;
create or replace function public.service_center(p_service uuid) returns uuid
language sql stable security definer set search_path = public as $$ select center_id from public.services where id = p_service $$;
create or replace function public.product_center(p_product uuid) returns uuid
language sql stable security definer set search_path = public as $$ select center_id from public.products where id = p_product $$;
create or replace function public.ticket_center(p_ticket uuid) returns uuid
language sql stable security definer set search_path = public as $$ select center_id from public.tickets where id = p_ticket $$;
create or replace function public.gift_card_center(p_card uuid) returns uuid
language sql stable security definer set search_path = public as $$ select center_id from public.gift_cards where id = p_card $$;
create or replace function public.package_center(p_pkg uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select c.center_id from public.client_packages p join public.clients c on c.id = p.client_id where p.id = p_pkg $$;

-- ─────────────────────────────────────────────
-- Que nadie mezcle datos de dos clínicas
-- ─────────────────────────────────────────────
create or replace function public.assert_center(p_expected uuid, p_actual uuid, p_what text) returns void
language plpgsql immutable as $$
begin
  if p_actual is not null and p_expected is distinct from p_actual then
    raise exception '% es de otra clínica', p_what using errcode = 'P0001';
  end if;
end $$;

create or replace function public.guard_appointment_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_center(new.center_id, public.client_center(new.client_id), 'La clienta');
  perform public.assert_center(new.center_id, public.service_center(new.service_id), 'El tratamiento');
  perform public.assert_center(new.center_id, (select center_id from public.rooms where id = new.room_id), 'La cabina');
  perform public.assert_center(new.center_id, (select center_id from public.machines where id = new.machine_id), 'La máquina');
  if new.staff_id is not null and not exists (select 1 from public.staff_centers where staff_id = new.staff_id and center_id = new.center_id) then
    raise exception 'Esa profesional no trabaja en esta clínica' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger appointments_center_guard before insert or update of center_id, client_id, service_id, room_id, machine_id, staff_id
  on public.appointments for each row execute function public.guard_appointment_center();

create or replace function public.guard_time_block_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_center(new.center_id, (select center_id from public.rooms where id = new.room_id), 'La cabina');
  perform public.assert_center(new.center_id, (select center_id from public.machines where id = new.machine_id), 'La máquina');
  return new;
end $$;
create trigger time_blocks_center_guard before insert or update on public.time_blocks
  for each row execute function public.guard_time_block_center();

create or replace function public.guard_payment_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_center(new.center_id, public.client_center(new.client_id), 'La clienta');
  perform public.assert_center(new.center_id, public.ticket_center(new.ticket_id), 'El ticket');
  perform public.assert_center(new.center_id, public.gift_card_center(new.gift_card_id), 'Esa tarjeta regalo');
  perform public.assert_center(new.center_id, (select center_id from public.appointments where id = new.appointment_id), 'La cita');
  return new;
end $$;
create trigger payments_center_guard before insert or update on public.payments
  for each row execute function public.guard_payment_center();

create or replace function public.guard_package_center() returns trigger
language plpgsql security definer set search_path = public as $$
declare c uuid := public.client_center(new.client_id);
begin
  perform public.assert_center(c, (select center_id from public.package_types where id = new.package_type_id), 'Ese tipo de bono');
  perform public.assert_center(c, public.service_center(new.service_id), 'El tratamiento');
  return new;
end $$;
create trigger client_packages_center_guard before insert or update on public.client_packages
  for each row execute function public.guard_package_center();

create or replace function public.guard_catalog_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'package_types' then
    perform public.assert_center(new.center_id, public.service_center(new.service_id), 'El tratamiento');
  elsif tg_table_name = 'services' then
    perform public.assert_center(new.center_id, (select center_id from public.machines where id = new.machine_id), 'La máquina');
  elsif tg_table_name = 'clients' then
    perform public.assert_center(new.center_id, (select center_id from public.client_categories where id = new.category_id), 'La categoría');
    if tg_op = 'UPDATE' and new.center_id is distinct from old.center_id then
      raise exception 'Una clienta no se puede pasar a otra clínica' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'waitlist' then
    perform public.assert_center(new.center_id, public.client_center(new.client_id), 'La clienta');
    perform public.assert_center(new.center_id, public.service_center(new.service_id), 'El tratamiento');
  elsif tg_table_name = 'gift_cards' then
    perform public.assert_center(new.center_id, public.client_center(new.buyer_client_id), 'La clienta');
  end if;
  return new;
end $$;
create trigger package_types_center_guard before insert or update on public.package_types for each row execute function public.guard_catalog_center();
create trigger services_center_guard      before insert or update on public.services      for each row execute function public.guard_catalog_center();
create trigger clients_center_guard       before insert or update on public.clients       for each row execute function public.guard_catalog_center();
create trigger waitlist_center_guard      before insert or update on public.waitlist      for each row execute function public.guard_catalog_center();
create trigger gift_cards_center_guard    before insert or update on public.gift_cards    for each row execute function public.guard_catalog_center();

create or replace function public.guard_service_product_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.assert_center(public.service_center(new.service_id), public.product_center(new.product_id), 'Ese producto');
  return new;
end $$;
create trigger service_products_center_guard before insert or update on public.service_products
  for each row execute function public.guard_service_product_center();

-- Los mensajes heredan la clínica de su clienta o su cita
create or replace function public.messages_center() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.center_id := coalesce(new.center_id,
    (select center_id from public.appointments where id = new.appointment_id),
    public.client_center(new.client_id));
  if new.center_id is null then raise exception 'Falta la clínica del mensaje' using errcode = 'P0001'; end if;
  perform public.assert_center(new.center_id, public.client_center(new.client_id), 'La clienta');
  return new;
end $$;
create trigger messages_center_fill before insert on public.messages for each row execute function public.messages_center();

-- El registro de cambios guarda de qué clínica es cada cambio
create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rid text;
  diff jsonb;
  row_json jsonb := to_jsonb(coalesce(new, old));
  keyname text := case when tg_table_name = 'client_health' then 'client_id' else 'id' end;
  v_center uuid;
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
  if tg_table_name in ('client_health','treatment_records') then
    diff := (select jsonb_agg(k) from jsonb_object_keys(diff) k);
  end if;
  v_center := coalesce(
    nullif(row_json ->> 'center_id', '')::uuid,
    public.client_center(nullif(row_json ->> 'client_id', '')::uuid),
    case when tg_table_name = 'centers' then nullif(row_json ->> 'id', '')::uuid end);
  insert into public.audit_log (actor, table_name, row_id, action, changes, center_id)
  values (auth.uid(), tg_table_name, rid, lower(tg_op), diff, v_center);
  return coalesce(new, old);
end $$;

-- ─────────────────────────────────────────────
-- Permisos: se rehacen todos, ahora por clínica
-- ─────────────────────────────────────────────
do $$
declare p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

alter table public.staff_centers enable row level security;

-- Clínicas y equipo
create policy centers_read   on public.centers for select to authenticated using (public.in_center(id));
create policy centers_update on public.centers for update to authenticated using (public.admin_in(id)) with check (public.admin_in(id));
create policy centers_insert on public.centers for insert to authenticated with check (public.is_manager());
create policy centers_delete on public.centers for delete to authenticated using (public.is_manager());

create policy staff_read on public.staff for select to authenticated using (
  id = auth.uid() or public.is_manager()
  or exists (select 1 from public.staff_centers sc where sc.staff_id = staff.id and public.in_center(sc.center_id)));
create policy staff_write on public.staff for update to authenticated using (
  public.is_manager() or (public.is_admin() and id <> auth.uid()
    and exists (select 1 from public.staff_centers sc where sc.staff_id = staff.id and public.admin_in(sc.center_id))))
  with check (public.is_manager() or (public.is_admin() and not is_manager));

create policy sc_read  on public.staff_centers for select to authenticated using (staff_id = auth.uid() or public.in_center(center_id));
create policy sc_write on public.staff_centers for all to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));

-- Catálogo de cada clínica: lo ve el equipo de la clínica, lo cambia su administración
create policy rooms_read    on public.rooms             for select to authenticated using (public.in_center(center_id));
create policy rooms_write   on public.rooms             for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy machines_read on public.machines          for select to authenticated using (public.in_center(center_id));
create policy machines_write on public.machines         for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy services_read on public.services          for select to authenticated using (public.in_center(center_id));
create policy services_write on public.services         for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy prod_read     on public.products          for select to authenticated using (public.in_center(center_id));
create policy prod_write    on public.products          for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy pkt_read      on public.package_types     for select to authenticated using (public.in_center(center_id));
create policy pkt_write     on public.package_types     for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy cat_read      on public.client_categories for select to authenticated using (public.in_center(center_id));
create policy cat_write     on public.client_categories for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy sp_read       on public.service_products  for select to authenticated using (public.in_center(public.service_center(service_id)));
create policy sp_write      on public.service_products  for all    to authenticated using (public.admin_in(public.service_center(service_id))) with check (public.admin_in(public.service_center(service_id)));
create policy tpl_read      on public.message_templates for select to authenticated using (center_id is null and public.is_staff() or public.in_center(center_id));
create policy tpl_write     on public.message_templates for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy set_read      on public.app_settings      for select to authenticated using (center_id is null and public.is_staff() or public.in_center(center_id));
create policy set_write     on public.app_settings      for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));

-- Clientas y todo lo suyo
create policy clients_read   on public.clients for select to authenticated using (public.in_center(center_id));
create policy clients_insert on public.clients for insert to authenticated with check (public.in_center(center_id));
create policy clients_update on public.clients for update to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));
create policy clients_delete on public.clients for delete to authenticated using (public.admin_in(center_id));

create policy health_all on public.client_health for all to authenticated
  using (public.can_see_health() and public.in_center(public.client_center(client_id)))
  with check (public.can_see_health() and public.in_center(public.client_center(client_id)));

create policy rec_read   on public.treatment_records for select to authenticated using (public.can_see_health() and public.in_center(public.client_center(client_id)));
create policy rec_insert on public.treatment_records for insert to authenticated with check (public.can_see_health() and public.in_center(public.client_center(client_id)));
create policy rec_update on public.treatment_records for update to authenticated
  using (public.can_see_health() and public.in_center(public.client_center(client_id)))
  with check (public.can_see_health() and public.in_center(public.client_center(client_id)));
create policy rec_delete on public.treatment_records for delete to authenticated using (public.admin_in(public.client_center(client_id)));

create policy ph_read   on public.client_photos for select to authenticated using (public.can_see_health() and public.in_center(public.client_center(client_id)));
create policy ph_insert on public.client_photos for insert to authenticated with check (public.can_see_health() and public.in_center(public.client_center(client_id)));
create policy ph_update on public.client_photos for update to authenticated
  using (public.can_see_health() and public.in_center(public.client_center(client_id)))
  with check (public.can_see_health() and public.in_center(public.client_center(client_id)));
create policy ph_delete on public.client_photos for delete to authenticated using (public.admin_in(public.client_center(client_id)));

create policy cp_read   on public.client_packages for select to authenticated using (public.in_center(public.client_center(client_id)));
create policy cp_insert on public.client_packages for insert to authenticated with check (public.in_center(public.client_center(client_id)));
create policy cp_update on public.client_packages for update to authenticated
  using (public.in_center(public.client_center(client_id))) with check (public.in_center(public.client_center(client_id)));
create policy cp_delete on public.client_packages for delete to authenticated using (public.admin_in(public.client_center(client_id)));

create policy pu_read   on public.package_uses for select to authenticated using (public.in_center(public.package_center(client_package_id)));
create policy pu_insert on public.package_uses for insert to authenticated with check (public.in_center(public.package_center(client_package_id)));
create policy pu_delete on public.package_uses for delete to authenticated using (public.in_center(public.package_center(client_package_id)));

create policy cn_read   on public.client_notes for select to authenticated using (public.in_center(public.client_center(client_id)));
create policy cn_insert on public.client_notes for insert to authenticated with check (public.in_center(public.client_center(client_id)) and author_id = auth.uid());
create policy cn_update on public.client_notes for update to authenticated
  using (public.in_center(public.client_center(client_id)) and (author_id = auth.uid() or public.admin_in(public.client_center(client_id))))
  with check (public.in_center(public.client_center(client_id)) and (author_id = auth.uid() or public.admin_in(public.client_center(client_id))));
create policy cn_delete on public.client_notes for delete to authenticated
  using (author_id = auth.uid() and public.in_center(public.client_center(client_id)) or public.admin_in(public.client_center(client_id)));

create policy wl_all on public.waitlist for all to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));
create policy messages_read on public.messages for select to authenticated using (public.in_center(center_id));

-- Agenda
create policy appts_read   on public.appointments for select to authenticated using (public.in_center(center_id));
create policy appts_insert on public.appointments for insert to authenticated with check (public.in_center(center_id));
create policy appts_update on public.appointments for update to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));
create policy appts_delete on public.appointments for delete to authenticated using (public.admin_in(center_id));
create policy blocks_all   on public.time_blocks  for all to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));

-- Dinero
create policy pay_read   on public.payments for select to authenticated using (public.in_center(center_id));
create policy pay_insert on public.payments for insert to authenticated with check (public.in_center(center_id));
create policy pay_update on public.payments for update to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy pay_delete on public.payments for delete to authenticated using (public.admin_in(center_id));
create policy cc_read    on public.cash_closings for select to authenticated using (public.in_center(center_id));
create policy cc_insert  on public.cash_closings for insert to authenticated with check (public.in_center(center_id));
create policy cc_delete  on public.cash_closings for delete to authenticated using (public.admin_in(center_id));

create policy tk_read  on public.tickets      for select to authenticated using (public.in_center(center_id));
create policy tk_notes on public.tickets      for update to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));
create policy tl_read  on public.ticket_lines for select to authenticated using (public.in_center(public.ticket_center(ticket_id)));

create policy gc_read   on public.gift_cards      for select to authenticated using (public.in_center(center_id));
create policy gc_update on public.gift_cards      for update to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy gcm_read  on public.gift_card_moves for select to authenticated using (public.in_center(public.gift_card_center(gift_card_id)));

create policy cs_read  on public.commission_settlements for select to authenticated using (public.admin_in(center_id) or staff_id = auth.uid());
create policy cs_write on public.commission_settlements for all to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy ce_read  on public.commission_entries for select to authenticated using (
  staff_id = auth.uid() or public.admin_in((select center_id from public.appointments where id = appointment_id)));
create policy ce_update on public.commission_entries for update to authenticated
  using (public.admin_in((select center_id from public.appointments where id = appointment_id)))
  with check (public.admin_in((select center_id from public.appointments where id = appointment_id)));

create policy sm_read   on public.stock_moves for select to authenticated using (public.in_center(public.product_center(product_id)));
create policy sm_insert on public.stock_moves for insert to authenticated with check (public.in_center(public.product_center(product_id)));

create policy audit_read on public.audit_log for select to authenticated using (
  public.is_manager() or (public.is_admin() and public.in_center(center_id)));

grant select, insert, update, delete on public.staff_centers to authenticated;

-- Fotos: solo del equipo clínico de la clínica de la clienta (ruta: <clienta>/<archivo>)
drop policy if exists fotos_read on storage.objects;
drop policy if exists fotos_insert on storage.objects;
drop policy if exists fotos_delete on storage.objects;
create or replace function public.photo_path_center(p_name text) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  return public.client_center(split_part(p_name, '/', 1)::uuid);
exception when others then return null;
end $$;
create policy fotos_read on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.can_see_health() and public.in_center(public.photo_path_center(name)));
create policy fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.can_see_health() and public.in_center(public.photo_path_center(name)));
create policy fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.admin_in(public.photo_path_center(name)));

-- ─────────────────────────────────────────────
-- Funciones con permisos especiales: ahora comprueban la clínica
-- ─────────────────────────────────────────────
create or replace function public.log_manual_message(p_client uuid, p_appointment uuid, p_kind text, p_body text, p_phone text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_center uuid := coalesce((select center_id from public.appointments where id = p_appointment), public.client_center(p_client));
begin
  if not public.in_center(v_center) then raise exception 'No autorizado' using errcode = '42501'; end if;
  insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, channel, sent_by)
  values (v_center, p_client, p_appointment, 'out', p_kind, p_phone, p_body, 'sent', 'manual', auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Código de tarjeta regalo con el prefijo de la clínica (SG-XXXX-XXXX, EV-XXXX-XXXX…)
create or replace function public.new_gift_code(p_center uuid) returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  idx   constant int[] := array[0,1,2,3,4,5,10,11];
  prefix text := coalesce(nullif(upper((select brand->>'gift_prefix' from public.centers where id = p_center)), ''), 'SG');
  bytes bytea;
  c text;
begin
  if prefix !~ '^[A-Z]{2}$' then prefix := 'SG'; end if;
  loop
    bytes := uuid_send(gen_random_uuid());
    c := prefix || '-';
    for i in 1..8 loop
      if i = 5 then c := c || '-'; end if;
      c := c || substr(alphabet, (get_byte(bytes, idx[i]) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.gift_cards where code = c);
  end loop;
  return c;
end $$;
revoke execute on function public.new_gift_code(uuid) from public, anon;

-- Ticket: todo de la misma clínica
create or replace function public.create_ticket(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_ticket   uuid;
  v_number   bigint;
  v_total    numeric(10,2) := 0;
  v_paid     numeric(10,2) := 0;
  v_line     jsonb;
  v_pay      jsonb;
  v_pos      int := 0;
  v_qty      numeric(10,2);
  v_price    numeric(10,2);
  v_disc     numeric(5,2);
  v_ltotal   numeric(10,2);
  v_kind     text;
  v_desc     text;
  v_card     public.gift_cards;
  v_card_id  uuid;
  v_gift     jsonb;
  v_has_gift boolean := false;
  v_client   uuid := nullif(p->>'client_id', '')::uuid;
  v_center   uuid := coalesce(nullif(p->>'center_id', '')::uuid, public.client_center(nullif(p->>'client_id', '')::uuid));
  v_validity int;
  v_staff    uuid;
begin
  if not public.in_center(v_center) then raise exception 'No autorizado' using errcode = '42501'; end if;
  perform public.assert_center(v_center, public.client_center(v_client), 'La clienta');
  perform public.assert_center(v_center, (select center_id from public.appointments where id = nullif(p->>'appointment_id', '')::uuid), 'La cita');
  if jsonb_typeof(p->'lines') <> 'array' or jsonb_array_length(p->'lines') = 0 then
    raise exception 'El ticket está vacío' using errcode = 'P0001';
  end if;

  insert into public.tickets (center_id, client_id, appointment_id, notes)
  values (v_center, v_client, nullif(p->>'appointment_id', '')::uuid, nullif(trim(p->>'notes'), ''))
  returning id, number into v_ticket, v_number;

  select coalesce((value->>'gift_card_months')::int, 12) into v_validity
    from public.app_settings where key = 'crm' and center_id = v_center;
  v_validity := coalesce(v_validity, 12);

  for v_line in select * from jsonb_array_elements(p->'lines') loop
    v_pos   := v_pos + 1;
    v_kind  := v_line->>'kind';
    v_qty   := coalesce(nullif(v_line->>'qty', '')::numeric, 1);
    v_price := coalesce(nullif(v_line->>'unit_price', '')::numeric, 0);
    v_disc  := coalesce(nullif(v_line->>'discount_pct', '')::numeric, 0);
    v_desc  := nullif(trim(v_line->>'description'), '');
    v_staff := nullif(v_line->>'staff_id', '')::uuid;
    if v_price < 0 or v_qty <= 0 or v_disc < 0 or v_disc > 100 then
      raise exception 'Revisa las unidades, el precio y el descuento de la línea %', v_pos using errcode = 'P0001';
    end if;
    if v_staff is not null and not exists (select 1 from public.staff_centers where staff_id = v_staff and center_id = v_center) then
      raise exception 'Esa profesional no trabaja en esta clínica' using errcode = 'P0001';
    end if;
    v_ltotal := round(v_qty * v_price * (1 - v_disc / 100), 2);
    v_card_id := null;

    if v_kind in ('medicina','estetica') then
      perform public.assert_center(v_center, public.service_center((v_line->>'service_id')::uuid), 'El tratamiento');
      select coalesce(v_desc, name) into v_desc from public.services where id = (v_line->>'service_id')::uuid;
      if v_desc is null then raise exception 'No encuentro el tratamiento de la línea %', v_pos using errcode = 'P0001'; end if;
    elsif v_kind = 'producto' then
      perform public.assert_center(v_center, public.product_center((v_line->>'product_id')::uuid), 'El producto');
      select coalesce(v_desc, name) into v_desc from public.products where id = (v_line->>'product_id')::uuid;
      if v_desc is null then raise exception 'No encuentro el producto de la línea %', v_pos using errcode = 'P0001'; end if;
      insert into public.stock_moves (product_id, qty, reason, ticket_id, notes)
      values ((v_line->>'product_id')::uuid, -v_qty, 'venta', v_ticket, 'Ticket nº ' || v_number);
    elsif v_kind = 'tarjeta_regalo' then
      if v_qty <> 1 then raise exception 'Cada tarjeta regalo va en su propia línea' using errcode = 'P0001'; end if;
      if v_ltotal <= 0 then raise exception 'La tarjeta regalo necesita un importe' using errcode = 'P0001'; end if;
      v_has_gift := true;
      v_gift := coalesce(v_line->'gift', '{}'::jsonb);
      insert into public.gift_cards (center_id, code, initial_amount, balance, buyer_client_id, beneficiary_name, beneficiary_phone,
                                     message, expires_at, ticket_id)
      values (v_center, public.new_gift_code(v_center), v_ltotal, v_ltotal, v_client, nullif(trim(v_gift->>'beneficiary_name'), ''),
              nullif(trim(v_gift->>'beneficiary_phone'), ''), nullif(trim(v_gift->>'message'), ''),
              coalesce(nullif(v_gift->>'expires_at', '')::date,
                       ((now() at time zone 'Europe/Madrid')::date + make_interval(months => v_validity))::date),
              v_ticket)
      returning * into v_card;
      v_card_id := v_card.id;
      insert into public.gift_card_moves (gift_card_id, amount, kind, ticket_id) values (v_card.id, v_ltotal, 'alta', v_ticket);
      v_desc := coalesce(v_desc, 'Tarjeta regalo') || ' · ' || v_card.code;
    elsif v_kind = 'otro' then
      if v_desc is null then raise exception 'Escribe el concepto de la línea %', v_pos using errcode = 'P0001'; end if;
    else
      raise exception 'Tipo de línea desconocido' using errcode = 'P0001';
    end if;

    insert into public.ticket_lines (ticket_id, position, kind, service_id, product_id, gift_card_id, description,
                                     qty, unit_price, discount_pct, total, staff_id)
    values (v_ticket, v_pos, v_kind, nullif(v_line->>'service_id', '')::uuid, nullif(v_line->>'product_id', '')::uuid,
            v_card_id, v_desc, v_qty, v_price, v_disc, v_ltotal, v_staff);
    v_total := v_total + v_ltotal;
  end loop;

  update public.tickets set total = v_total where id = v_ticket;

  if jsonb_typeof(p->'payments') = 'array' then
    for v_pay in select * from jsonb_array_elements(p->'payments') loop
      perform public.ticket_add_payment(v_ticket, v_pay, v_has_gift);
    end loop;
  end if;

  select paid into v_paid from public.tickets where id = v_ticket;
  if v_paid > v_total then
    raise exception 'Se está cobrando más (% €) que el total del ticket (% €)', v_paid, v_total using errcode = 'P0001';
  end if;
  return v_ticket;
end $$;

create or replace function public.ticket_add_payment(p_ticket uuid, p_pay jsonb, p_has_gift boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  t        public.tickets;
  v_amount numeric(10,2) := round(coalesce(nullif(p_pay->>'amount', '')::numeric, 0), 2);
  v_method text := coalesce(p_pay->>'method', 'tarjeta');
  v_card   uuid;
  v_code   text := upper(regexp_replace(coalesce(p_pay->>'gift_code', ''), '\s', '', 'g'));
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null or not public.in_center(t.center_id) then raise exception 'No encuentro el ticket' using errcode = 'P0001'; end if;
  if v_amount = 0 then return; end if;
  if v_amount < 0 then raise exception 'Para devolver dinero, anula el ticket' using errcode = 'P0001'; end if;
  if t.status = 'anulado' then raise exception 'El ticket está anulado' using errcode = 'P0001'; end if;

  if v_method = 'tarjeta_regalo' then
    if coalesce(p_has_gift, exists (select 1 from public.ticket_lines where ticket_id = p_ticket and kind = 'tarjeta_regalo')) then
      raise exception 'Una tarjeta regalo no se puede pagar con otra tarjeta regalo' using errcode = 'P0001';
    end if;
    -- solo se buscan tarjetas de esta clínica
    select id into v_card from public.gift_cards where code = v_code and center_id = t.center_id;
    if v_card is null then raise exception 'No existe ninguna tarjeta regalo de esta clínica con el código %', v_code using errcode = 'P0001'; end if;
  end if;

  insert into public.payments (center_id, client_id, ticket_id, gift_card_id, concept, amount, method, notes)
  values (t.center_id, t.client_id, t.id, v_card, 'Ticket nº ' || t.number, v_amount, v_method, nullif(p_pay->>'notes', ''));

  if (select paid from public.tickets where id = p_ticket) > t.total then
    raise exception 'Se está cobrando más que lo pendiente del ticket' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.void_ticket(p_ticket uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  t public.tickets;
  l record;
begin
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null or not public.in_center(t.center_id) then raise exception 'No encuentro el ticket' using errcode = 'P0001'; end if;
  if not public.admin_in(t.center_id) then raise exception 'Solo administración puede anular tickets' using errcode = '42501'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Escribe el motivo de la anulación' using errcode = 'P0001'; end if;
  if t.status = 'anulado' then raise exception 'El ticket ya está anulado' using errcode = 'P0001'; end if;

  for l in select g.* from public.ticket_lines tl join public.gift_cards g on g.id = tl.gift_card_id where tl.ticket_id = p_ticket loop
    if l.balance < l.initial_amount then
      raise exception 'La tarjeta regalo % de este ticket ya se ha usado: no se puede anular', l.code using errcode = 'P0001';
    end if;
    update public.gift_cards set status = 'anulada', balance = 0 where id = l.id;
    insert into public.gift_card_moves (gift_card_id, amount, kind, ticket_id) values (l.id, -l.initial_amount, 'anulacion', p_ticket);
  end loop;

  delete from public.payments where ticket_id = p_ticket;

  for l in select product_id, qty from public.ticket_lines where ticket_id = p_ticket and kind = 'producto' and product_id is not null loop
    insert into public.stock_moves (product_id, qty, reason, ticket_id, notes)
    values (l.product_id, l.qty, 'devolucion', p_ticket, 'Anulación del ticket nº ' || t.number);
  end loop;

  update public.tickets set status = 'anulado', void_reason = trim(p_reason), voided_at = now() where id = p_ticket;
end $$;

-- Las estadísticas solo de una clínica a la que se tiene acceso
create or replace function public.stats_for(p_from timestamptz, p_to timestamptz, p_center uuid)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
begin
  if not public.in_center(p_center) then raise exception 'No autorizado' using errcode = '42501'; end if;
  return public.stats_overview(p_from, p_to, p_center);
end $$;
grant execute on function public.stats_for(timestamptz, timestamptz, uuid) to authenticated;

revoke execute on function public.in_center(uuid), public.admin_in(uuid), public.is_manager(), public.default_center(),
  public.my_centers(), public.client_center(uuid), public.service_center(uuid), public.product_center(uuid),
  public.ticket_center(uuid), public.gift_card_center(uuid), public.package_center(uuid), public.photo_path_center(text) from anon;
