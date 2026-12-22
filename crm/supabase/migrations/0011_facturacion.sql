-- ═════════════════════════════════════════════════════════════
-- Facturación
--   · Cada clínica factura a nombre de una empresa (las dos pueden ser la misma)
--   · Series con numeración correlativa por año: T (simplificadas), F (completas), R (rectificativas)
--   · Al hacer un ticket o vender un bono sale sola la factura simplificada
--   · Factura completa con los datos de la clienta (sustituye a la simplificada) y rectificativas
--   · Una factura emitida no se puede tocar ni borrar; se corrige con una rectificativa
--   · Cada factura lleva la huella (SHA-256) encadenada con la anterior, como pide Verifactu,
--     para poder enviarlas a Hacienda cuando toque
-- ═════════════════════════════════════════════════════════════

create table public.billing_entities (
  id                uuid primary key default gen_random_uuid(),
  legal_name        text not null check (length(trim(legal_name)) > 1),
  nif               text not null check (nif ~ '^[A-Z0-9]{9}$'),
  address           text,
  postal_code       text,
  city              text,
  province          text,
  auto_invoice      boolean not null default true,       -- factura simplificada al hacer cada ticket
  simplified_limit  numeric(10,2) not null default 3000, -- por encima, hace falta factura completa
  invoice_note      text,                                -- texto al pie (registro mercantil, etc.)
  created_at        timestamptz not null default now()
);

alter table public.centers add column billing_entity_id uuid references public.billing_entities(id) on delete set null;

-- IVA de cada cosa que se vende (se puede cambiar por tratamiento o producto)
alter table public.services      add column vat_rate numeric(5,2) not null default 21 check (vat_rate in (0, 4, 10, 21));
alter table public.products      add column vat_rate numeric(5,2) not null default 21 check (vat_rate in (0, 4, 10, 21));
alter table public.package_types add column vat_rate numeric(5,2) not null default 21 check (vat_rate in (0, 4, 10, 21));

-- Datos fiscales de la clienta, para su factura completa
alter table public.clients
  add column tax_id          text,
  add column billing_address text;

create table public.invoice_series (
  entity_id    uuid not null references public.billing_entities(id) on delete cascade,
  code         text not null check (code in ('T', 'F', 'R')),
  year         int  not null check (year between 2020 and 2100),
  next_number  int  not null default 1 check (next_number > 0),
  primary key (entity_id, code, year)
);

create table public.invoices (
  id                 uuid primary key default gen_random_uuid(),
  seq                bigint generated always as identity unique,  -- orden de emisión (para encadenar)
  entity_id          uuid not null references public.billing_entities(id),
  center_id          uuid not null references public.centers(id),
  series             text not null check (series in ('T', 'F', 'R')),
  year               int  not null,
  number             int  not null,
  code               text not null,                          -- T2027-000123
  kind               text not null check (kind in ('simplificada', 'completa', 'rectificativa')),
  verifactu_type     text not null check (verifactu_type in ('F1', 'F2', 'F3', 'R1', 'R5')),
  issued_at          timestamptz not null default now(),
  ticket_id          uuid references public.tickets(id),
  client_package_id  uuid references public.client_packages(id),
  client_id          uuid references public.clients(id),
  issuer             jsonb not null,                         -- datos de la empresa en el momento de emitirla
  customer           jsonb,                                  -- nombre, NIF y dirección (completas)
  lines              jsonb not null,
  vat_breakdown      jsonb not null,
  base_total         numeric(10,2) not null,
  vat_total          numeric(10,2) not null,
  total              numeric(10,2) not null,
  rectifies_id       uuid references public.invoices(id),
  substitutes_id     uuid references public.invoices(id),
  reason             text,
  prev_hash          text,
  hash               text not null,
  aeat_status        text not null default 'pendiente' check (aeat_status in ('pendiente', 'enviada', 'aceptada', 'rechazada')),
  created_by         uuid default auth.uid() references public.staff(id),
  unique (entity_id, series, year, number)
);
create index invoices_center_idx on public.invoices (center_id, issued_at desc);
create index invoices_ticket_idx on public.invoices (ticket_id);
create index invoices_client_idx on public.invoices (client_id);
create index invoices_chain_idx  on public.invoices (entity_id, seq desc);

-- Una factura emitida no se toca: solo puede cambiar el estado del envío a Hacienda
create or replace function public.invoices_frozen() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Una factura emitida no se puede borrar: haz una rectificativa' using errcode = 'P0001'; end if;
  if (to_jsonb(new) - 'aeat_status') is distinct from (to_jsonb(old) - 'aeat_status') then
    raise exception 'Una factura emitida no se puede modificar: haz una rectificativa' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger invoices_frozen before update or delete on public.invoices for each row execute function public.invoices_frozen();

-- ─────────────────────────────────────────────
-- Emitir una factura (uso interno: la llaman las funciones de abajo)
-- ─────────────────────────────────────────────
create or replace function public.fmt_amount(n numeric) returns text
language sql immutable as $$ select trim(to_char(round(n, 2), 'FM999999990.00')) $$;

create or replace function public.invoice_emit(
  p_center uuid, p_kind text, p_vtype text, p_lines jsonb, p_at timestamptz default now(),
  p_ticket uuid default null, p_package uuid default null, p_client uuid default null, p_customer jsonb default null,
  p_rectifies uuid default null, p_substitutes uuid default null, p_reason text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e        public.billing_entities;
  v_series text := case p_kind when 'simplificada' then 'T' when 'completa' then 'F' else 'R' end;
  v_year   int  := extract(year from (p_at at time zone 'Europe/Madrid'))::int;
  v_num    int;
  v_code   text;
  v_prev   text;
  v_hash   text;
  v_lines  jsonb := '[]';
  v_vat    jsonb := '[]';
  v_base   numeric(10,2) := 0;
  v_cuota  numeric(10,2) := 0;
  v_total  numeric(10,2) := 0;
  l        jsonb;
  v_rate   numeric;
  v_ltotal numeric(10,2);
  v_lbase  numeric(10,2);
  r        record;
  v_id     uuid;
begin
  select be.* into e from public.billing_entities be join public.centers c on c.billing_entity_id = be.id where c.id = p_center for update of be;
  if e.id is null then raise exception 'Falta poner los datos fiscales de la clínica en Ajustes → Facturación' using errcode = 'P0001'; end if;

  -- Líneas con su base e IVA (los precios del ticket llevan el IVA incluido)
  for l in select * from jsonb_array_elements(p_lines) loop
    v_rate   := coalesce((l->>'vat_rate')::numeric, 21);
    v_ltotal := round((l->>'total')::numeric, 2);
    v_lbase  := round(v_ltotal / (1 + v_rate / 100), 2);
    v_lines  := v_lines || jsonb_build_object(
      'description', l->>'description', 'qty', coalesce((l->>'qty')::numeric, 1), 'unit_price', (l->>'unit_price')::numeric,
      'discount_pct', coalesce((l->>'discount_pct')::numeric, 0), 'vat_rate', v_rate, 'base', v_lbase, 'vat', v_ltotal - v_lbase, 'total', v_ltotal);
  end loop;
  if jsonb_array_length(v_lines) = 0 then raise exception 'La factura no tiene líneas' using errcode = 'P0001'; end if;

  for r in select (x->>'vat_rate')::numeric as rate, sum((x->>'total')::numeric) as total
           from jsonb_array_elements(v_lines) x group by 1 order by 1 desc loop
    v_lbase := round(r.total / (1 + r.rate / 100), 2);
    v_vat   := v_vat || jsonb_build_object('rate', r.rate, 'base', v_lbase, 'vat', round(r.total, 2) - v_lbase, 'total', round(r.total, 2));
    v_base  := v_base + v_lbase;
    v_cuota := v_cuota + round(r.total, 2) - v_lbase;
    v_total := v_total + round(r.total, 2);
  end loop;

  -- Número correlativo (sin huecos) y huella encadenada con la factura anterior de la empresa
  insert into public.invoice_series (entity_id, code, year) values (e.id, v_series, v_year) on conflict do nothing;
  update public.invoice_series set next_number = next_number + 1
   where entity_id = e.id and code = v_series and year = v_year returning next_number - 1 into v_num;
  v_code := v_series || v_year || '-' || lpad(v_num::text, 6, '0');
  select hash into v_prev from public.invoices where entity_id = e.id order by seq desc limit 1;
  v_hash := upper(encode(sha256(convert_to(
      'IDEmisorFactura=' || e.nif || '&NumSerieFactura=' || v_code
    || '&FechaExpedicionFactura=' || to_char(p_at at time zone 'Europe/Madrid', 'DD-MM-YYYY')
    || '&TipoFactura=' || p_vtype || '&CuotaTotal=' || public.fmt_amount(v_cuota) || '&ImporteTotal=' || public.fmt_amount(v_total)
    || '&Huella=' || coalesce(v_prev, '')
    || '&FechaHoraHusoGenRegistro=' || to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') || '+00:00', 'UTF8')), 'hex'));

  insert into public.invoices (entity_id, center_id, series, year, number, code, kind, verifactu_type, issued_at, ticket_id, client_package_id,
                               client_id, issuer, customer, lines, vat_breakdown, base_total, vat_total, total, rectifies_id, substitutes_id,
                               reason, prev_hash, hash)
  values (e.id, p_center, v_series, v_year, v_num, v_code, p_kind, p_vtype, p_at, p_ticket, p_package, p_client,
          jsonb_build_object('legal_name', e.legal_name, 'nif', e.nif, 'address', e.address, 'postal_code', e.postal_code,
                             'city', e.city, 'province', e.province, 'note', e.invoice_note),
          p_customer, v_lines, v_vat, v_base, v_cuota, v_total, p_rectifies, p_substitutes, nullif(trim(p_reason), ''), v_prev, v_hash)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.invoice_emit(uuid, text, text, jsonb, timestamptz, uuid, uuid, uuid, jsonb, uuid, uuid, text) from public, anon, authenticated;

-- Líneas facturables de un ticket (las tarjetas regalo no se facturan al venderlas: se factura lo que se paga con ellas)
create or replace function public.ticket_invoice_lines(p_ticket uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'description', tl.description, 'qty', tl.qty, 'unit_price', tl.unit_price, 'discount_pct', tl.discount_pct, 'total', tl.total,
           'vat_rate', coalesce(s.vat_rate, p.vat_rate, 21)) order by tl.position), '[]')
    from public.ticket_lines tl
    left join public.services s on s.id = tl.service_id
    left join public.products p on p.id = tl.product_id
   where tl.ticket_id = p_ticket and tl.kind <> 'tarjeta_regalo' and tl.total > 0
$$;
revoke execute on function public.ticket_invoice_lines(uuid) from public, anon, authenticated;

-- La factura que vale ahora para un ticket o un bono (la última que no se ha sustituido ni rectificado)
create or replace function public.live_invoice(p_ticket uuid, p_package uuid) returns public.invoices
language sql stable security definer set search_path = public as $$
  select i.* from public.invoices i
   where i.kind <> 'rectificativa'
     and ((p_ticket is not null and i.ticket_id = p_ticket) or (p_package is not null and i.client_package_id = p_package))
     and not exists (select 1 from public.invoices s where s.substitutes_id = i.id)
     and not exists (select 1 from public.invoices x where x.rectifies_id = i.id)
   order by i.issued_at desc limit 1
$$;
revoke execute on function public.live_invoice(uuid, uuid) from public, anon, authenticated;

-- Factura simplificada de un ticket (si su empresa factura sola y no pasa del límite)
create or replace function public.invoice_for_ticket(p_ticket uuid, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t       public.tickets;
  e       public.billing_entities;
  v_lines jsonb;
  v_sum   numeric;
begin
  select * into t from public.tickets where id = p_ticket;
  if t.id is null or t.status <> 'valido' then return null; end if;
  if exists (select 1 from public.invoices where ticket_id = p_ticket) then return null; end if;
  select be.* into e from public.billing_entities be join public.centers c on c.billing_entity_id = be.id where c.id = t.center_id;
  if e.id is null or not e.auto_invoice then return null; end if;
  v_lines := public.ticket_invoice_lines(p_ticket);
  select coalesce(sum((x->>'total')::numeric), 0) into v_sum from jsonb_array_elements(v_lines) x;
  if v_sum <= 0 or v_sum > e.simplified_limit then return null; end if; -- por encima del límite: factura completa a mano
  return public.invoice_emit(t.center_id, 'simplificada', 'F2', v_lines, p_at, p_ticket => t.id, p_client => t.client_id);
end $$;
revoke execute on function public.invoice_for_ticket(uuid, timestamptz) from public, anon, authenticated;

-- Factura simplificada de un bono vendido
create or replace function public.invoice_for_package(p_package uuid, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  k        record;
  e        public.billing_entities;
begin
  select cp.*, c.center_id, coalesce(pt.vat_rate, s.vat_rate, 21) as vat_rate into k
    from public.client_packages cp
    join public.clients c on c.id = cp.client_id
    left join public.package_types pt on pt.id = cp.package_type_id
    left join public.services s on s.id = cp.service_id
   where cp.id = p_package;
  if k.id is null or coalesce(k.price, 0) <= 0 then return null; end if;
  if exists (select 1 from public.invoices where client_package_id = p_package) then return null; end if;
  select be.* into e from public.billing_entities be join public.centers c on c.billing_entity_id = be.id where c.id = k.center_id;
  if e.id is null or not e.auto_invoice or k.price > e.simplified_limit then return null; end if;
  return public.invoice_emit(k.center_id, 'simplificada', 'F2',
    jsonb_build_array(jsonb_build_object('description', 'Bono: ' || k.name, 'qty', 1, 'unit_price', k.price, 'total', k.price, 'vat_rate', k.vat_rate)),
    p_at, p_package => k.id, p_client => k.client_id);
end $$;
revoke execute on function public.invoice_for_package(uuid, timestamptz) from public, anon, authenticated;

-- Al cerrar la transacción del ticket (ya con sus líneas) sale la factura
create or replace function public.tickets_auto_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.invoice_for_ticket(new.id);
  return null;
end $$;
create constraint trigger tickets_auto_invoice after insert on public.tickets
  deferrable initially deferred for each row execute function public.tickets_auto_invoice();

create or replace function public.packages_auto_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.invoice_for_package(new.id);
  return null;
end $$;
create constraint trigger packages_auto_invoice after insert on public.client_packages
  deferrable initially deferred for each row execute function public.packages_auto_invoice();

-- Rectificativa que anula entera una factura (importes en negativo)
create or replace function public.invoice_rectify_internal(p_invoice uuid, p_reason text, p_at timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  i      public.invoices;
  v_neg  jsonb;
begin
  select * into i from public.invoices where id = p_invoice;
  if i.id is null then raise exception 'No encuentro la factura' using errcode = 'P0001'; end if;
  if i.kind = 'rectificativa' then raise exception 'Una rectificativa no se rectifica' using errcode = 'P0001'; end if;
  if exists (select 1 from public.invoices where rectifies_id = i.id) then raise exception 'Esa factura ya está rectificada' using errcode = 'P0001'; end if;
  if exists (select 1 from public.invoices where substitutes_id = i.id) then raise exception 'Esa factura se sustituyó por una completa: rectifica la completa' using errcode = 'P0001'; end if;
  select jsonb_agg(x || jsonb_build_object('qty', -(x->>'qty')::numeric, 'total', -(x->>'total')::numeric)) into v_neg from jsonb_array_elements(i.lines) x;
  return public.invoice_emit(i.center_id, 'rectificativa', case when i.kind = 'simplificada' then 'R5' else 'R1' end, v_neg, p_at,
    p_ticket => i.ticket_id, p_package => i.client_package_id, p_client => i.client_id, p_customer => i.customer,
    p_rectifies => i.id, p_reason => coalesce(nullif(trim(p_reason), ''), 'Anulación'));
end $$;
revoke execute on function public.invoice_rectify_internal(uuid, text, timestamptz) from public, anon, authenticated;

-- Si se anula un ticket, su factura se rectifica sola
create or replace function public.tickets_void_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  i public.invoices;
begin
  if new.status = 'anulado' and old.status <> 'anulado' then
    i := public.live_invoice(new.id, null);
    if i.id is not null then perform public.invoice_rectify_internal(i.id, 'Ticket anulado: ' || coalesce(new.void_reason, '')); end if;
  end if;
  return null;
end $$;
create trigger tickets_void_invoice after update of status on public.tickets for each row execute function public.tickets_void_invoice();

-- ─────────────────────────────────────────────
-- Lo que hace el equipo
-- ─────────────────────────────────────────────

-- Factura completa con los datos de la clienta. Si ya tenía simplificada, la sustituye (F3).
create or replace function public.invoice_full(p_ticket uuid, p_package uuid, p_customer jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_center uuid;
  v_client uuid;
  v_lines  jsonb;
  prev     public.invoices;
  v_name   text := nullif(trim(p_customer->>'name'), '');
  v_nif    text := upper(regexp_replace(coalesce(p_customer->>'nif', ''), '[^A-Za-z0-9]', '', 'g'));
  v_cust   jsonb;
begin
  if p_ticket is not null then
    select center_id, client_id into v_center, v_client from public.tickets where id = p_ticket and status = 'valido';
    v_lines := public.ticket_invoice_lines(p_ticket);
  elsif p_package is not null then
    select c.center_id, cp.client_id into v_center, v_client from public.client_packages cp join public.clients c on c.id = cp.client_id where cp.id = p_package;
    select jsonb_build_array(jsonb_build_object('description', 'Bono: ' || cp.name, 'qty', 1, 'unit_price', cp.price, 'total', cp.price,
             'vat_rate', coalesce(pt.vat_rate, s.vat_rate, 21)))
      into v_lines from public.client_packages cp left join public.package_types pt on pt.id = cp.package_type_id
      left join public.services s on s.id = cp.service_id where cp.id = p_package and cp.price > 0;
  end if;
  if v_center is null or not public.in_center(v_center) then raise exception 'No encuentro el ticket' using errcode = 'P0001'; end if;
  if v_lines is null or jsonb_array_length(v_lines) = 0 then raise exception 'No hay nada que facturar' using errcode = 'P0001'; end if;
  if v_name is null then raise exception 'Escribe el nombre o la razón social' using errcode = 'P0001'; end if;
  if v_nif !~ '^[A-Z0-9]{9}$' then raise exception 'El NIF no es válido' using errcode = 'P0001'; end if;
  v_cust := jsonb_build_object('name', v_name, 'nif', v_nif, 'address', nullif(trim(p_customer->>'address'), ''));

  prev := public.live_invoice(p_ticket, p_package);
  if prev.kind = 'completa' then raise exception 'Ya tiene factura completa (%). Si hay que corregirla, rectifícala.', prev.code using errcode = 'P0001'; end if;

  -- Se guardan los datos fiscales en la ficha para la próxima vez
  if v_client is not null then
    update public.clients set tax_id = v_nif, billing_address = coalesce(v_cust->>'address', billing_address) where id = v_client;
  end if;
  return public.invoice_emit(v_center, 'completa', case when prev.id is null then 'F1' else 'F3' end, v_lines,
    p_ticket => p_ticket, p_package => p_package, p_client => v_client, p_customer => v_cust, p_substitutes => prev.id);
end $$;
revoke execute on function public.invoice_full(uuid, uuid, jsonb) from public, anon;

-- Rectificar una factura a mano (solo administración)
create or replace function public.invoice_rectify(p_invoice uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_center uuid;
begin
  select center_id into v_center from public.invoices where id = p_invoice;
  if v_center is null or not public.in_center(v_center) then raise exception 'No encuentro la factura' using errcode = 'P0001'; end if;
  if not public.admin_in(v_center) then raise exception 'Solo administración puede rectificar facturas' using errcode = '42501'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Escribe el motivo' using errcode = 'P0001'; end if;
  return public.invoice_rectify_internal(p_invoice, p_reason);
end $$;
revoke execute on function public.invoice_rectify(uuid, text) from public, anon;

-- Emitir la simplificada a mano (por ejemplo, si la empresa no factura sola)
create or replace function public.invoice_simplified(p_ticket uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t public.tickets;
  v_lines jsonb;
begin
  select * into t from public.tickets where id = p_ticket and status = 'valido';
  if t.id is null or not public.in_center(t.center_id) then raise exception 'No encuentro el ticket' using errcode = 'P0001'; end if;
  if (public.live_invoice(p_ticket, null)).id is not null then raise exception 'Este ticket ya tiene factura' using errcode = 'P0001'; end if;
  v_lines := public.ticket_invoice_lines(p_ticket);
  if jsonb_array_length(v_lines) = 0 then raise exception 'No hay nada que facturar' using errcode = 'P0001'; end if;
  return public.invoice_emit(t.center_id, 'simplificada', 'F2', v_lines, p_ticket => t.id, p_client => t.client_id);
end $$;
revoke execute on function public.invoice_simplified(uuid) from public, anon;

-- Empezar la numeración donde se quedó Gesden (solo si esa serie aún no tiene facturas ese año)
create or replace function public.invoice_series_start(p_entity uuid, p_code text, p_year int, p_next int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Solo administración' using errcode = '42501'; end if;
  if p_next is null or p_next < 1 then raise exception 'El número tiene que ser 1 o más' using errcode = 'P0001'; end if;
  if exists (select 1 from public.invoices where entity_id = p_entity and series = p_code and year = p_year) then
    raise exception 'Esa serie ya tiene facturas este año: la numeración no se puede cambiar' using errcode = 'P0001';
  end if;
  insert into public.invoice_series (entity_id, code, year, next_number) values (p_entity, p_code, p_year, p_next)
  on conflict (entity_id, code, year) do update set next_number = excluded.next_number;
end $$;
revoke execute on function public.invoice_series_start(uuid, text, int, int) from public, anon;

-- ─────────────────────────────────────────────
-- Permisos
-- ─────────────────────────────────────────────
alter table public.billing_entities enable row level security;
alter table public.invoice_series   enable row level security;
alter table public.invoices         enable row level security;

create policy billing_entities_read on public.billing_entities for select to authenticated using (true);
create policy billing_entities_write on public.billing_entities for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy invoice_series_read on public.invoice_series for select to authenticated using (true);
create policy invoices_read on public.invoices for select to authenticated using (public.in_center(center_id));
-- Las facturas solo se crean con las funciones de arriba: nadie inserta, cambia ni borra a mano
grant select on public.invoices, public.invoice_series to authenticated;
grant select, insert, update on public.billing_entities to authenticated;
grant execute on function public.invoice_full(uuid, uuid, jsonb), public.invoice_rectify(uuid, text),
  public.invoice_simplified(uuid), public.invoice_series_start(uuid, text, int, int) to authenticated;
