-- ═════════════════════════════════════════════════════════════
-- Tickets desde la ficha, anotaciones y tarjetas regalo
--   · Cada tratamiento es de «Medicina estética» o de «Estética»
--   · Un ticket junta tratamientos, productos y tarjetas regalo
--   · Las tarjetas regalo llevan un código y un saldo que se gasta en uno o varios tickets
-- ═════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────
-- Áreas de los tratamientos (como en Gesden)
-- ─────────────────────────────────────────────
alter table public.services
  add column area text not null default 'estetica' check (area in ('medicina','estetica'));

-- ─────────────────────────────────────────────
-- Anotaciones de la ficha
-- ─────────────────────────────────────────────
create table public.client_notes (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.clients(id) on delete cascade,
  body        text not null check (length(trim(body)) > 0),
  pinned      boolean not null default false,
  author_id   uuid default auth.uid() references public.staff(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index client_notes_client_idx on public.client_notes (client_id, created_at desc);

-- ─────────────────────────────────────────────
-- Tickets
-- ─────────────────────────────────────────────
create table public.tickets (
  id              uuid primary key default gen_random_uuid(),
  number          bigint generated always as identity unique,
  center_id       uuid not null references public.centers(id),
  client_id       uuid references public.clients(id) on delete set null,
  appointment_id  uuid references public.appointments(id) on delete set null,
  total           numeric(10,2) not null default 0,
  paid            numeric(10,2) not null default 0,
  notes           text,
  status          text not null default 'valido' check (status in ('valido','anulado')),
  void_reason     text,
  voided_at       timestamptz,
  created_by      uuid default auth.uid() references public.staff(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index tickets_client_idx on public.tickets (client_id, created_at desc);
create index tickets_center_idx on public.tickets (center_id, created_at desc);

create table public.ticket_lines (
  id            uuid primary key default gen_random_uuid(),
  ticket_id     uuid not null references public.tickets(id) on delete cascade,
  position      int not null default 0,
  kind          text not null check (kind in ('medicina','estetica','producto','tarjeta_regalo','otro')),
  service_id    uuid references public.services(id) on delete set null,
  product_id    uuid references public.products(id) on delete set null,
  gift_card_id  uuid,
  description   text not null,
  qty           numeric(10,2) not null default 1 check (qty > 0),
  unit_price    numeric(10,2) not null check (unit_price >= 0),
  discount_pct  numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  total         numeric(10,2) not null,
  staff_id      uuid references public.staff(id) on delete set null
);
create index ticket_lines_ticket_idx on public.ticket_lines (ticket_id, position);
create index ticket_lines_service_idx on public.ticket_lines (service_id);
create index ticket_lines_product_idx on public.ticket_lines (product_id);

alter table public.stock_moves add column ticket_id uuid references public.tickets(id) on delete set null;

-- ─────────────────────────────────────────────
-- Tarjetas regalo
-- ─────────────────────────────────────────────
create table public.gift_cards (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique check (code ~ '^[A-Z0-9-]{6,24}$'),
  initial_amount     numeric(10,2) not null check (initial_amount > 0),
  balance            numeric(10,2) not null check (balance >= 0),
  buyer_client_id    uuid references public.clients(id) on delete set null,
  beneficiary_name   text,
  beneficiary_phone  text,
  message            text,
  issued_at          timestamptz not null default now(),
  expires_at         date,
  status             text not null default 'activa' check (status in ('activa','gastada','anulada')),
  origin             text not null default 'clinica' check (origin in ('clinica','web')),
  ticket_id          uuid references public.tickets(id) on delete set null,
  notes              text,
  created_by         uuid default auth.uid() references public.staff(id) on delete set null,
  check (balance <= initial_amount)
);
create index gift_cards_beneficiary_idx on public.gift_cards (lower(beneficiary_name));

alter table public.ticket_lines
  add constraint ticket_lines_gift_card_fk foreign key (gift_card_id) references public.gift_cards(id) on delete set null;

create table public.gift_card_moves (
  id            uuid primary key default gen_random_uuid(),
  gift_card_id  uuid not null references public.gift_cards(id) on delete cascade,
  amount        numeric(10,2) not null check (amount <> 0),   -- + carga / devolución, − gasto
  kind          text not null check (kind in ('alta','gasto','devolucion','anulacion','ajuste')),
  ticket_id     uuid references public.tickets(id) on delete set null,
  payment_id    uuid,                                          -- sin FK: queda la huella aunque se borre el cobro
  created_by    uuid default auth.uid() references public.staff(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index gift_card_moves_card_idx on public.gift_card_moves (gift_card_id, created_at desc);

alter table public.payments
  add column ticket_id    uuid references public.tickets(id) on delete set null,
  add column gift_card_id uuid references public.gift_cards(id) on delete restrict;
create index payments_ticket_idx on public.payments (ticket_id);

-- Código legible y difícil de adivinar: SG-XXXX-XXXX (sin 0/O ni 1/I para no confundirse)
create or replace function public.new_gift_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  idx   constant int[] := array[0,1,2,3,4,5,10,11];  -- bytes al azar de un UUID v4 (sin los de versión)
  bytes bytea;
  c text;
begin
  loop
    bytes := uuid_send(gen_random_uuid());
    c := 'SG-';
    for i in 1..8 loop
      if i = 5 then c := c || '-'; end if;
      c := c || substr(alphabet, (get_byte(bytes, idx[i]) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.gift_cards where code = c);
  end loop;
  return c;
end $$;

-- Una tarjeta regalo se puede usar si está activa y no ha caducado (hora de Madrid)
create or replace function public.gift_card_usable(g public.gift_cards) returns boolean
language sql stable as $$
  select g.status = 'activa' and (g.expires_at is null or g.expires_at >= (now() at time zone 'Europe/Madrid')::date)
$$;

-- ─────────────────────────────────────────────
-- Cobros con tarjeta regalo: el saldo se descuenta y se devuelve solo
-- ─────────────────────────────────────────────
create or replace function public.payments_gift_card() returns trigger
language plpgsql security definer set search_path = public as $$
declare g public.gift_cards;
begin
  if tg_op = 'INSERT' then
    if new.method = 'tarjeta_regalo' and new.gift_card_id is null then
      raise exception 'Indica el código de la tarjeta regalo' using errcode = 'P0001';
    end if;
    if new.gift_card_id is null then return null; end if;
    if new.method <> 'tarjeta_regalo' then
      raise exception 'Una tarjeta regalo solo se puede usar como forma de pago «Tarjeta regalo»' using errcode = 'P0001';
    end if;
    select * into g from public.gift_cards where id = new.gift_card_id for update;
    if new.amount > 0 then
      if not public.gift_card_usable(g) then
        raise exception 'La tarjeta regalo % no se puede usar (está %)', g.code,
          case when g.status = 'activa' then 'caducada' else g.status end using errcode = 'P0001';
      end if;
      if g.balance < new.amount then
        raise exception 'A la tarjeta regalo % solo le quedan % €', g.code, g.balance using errcode = 'P0001';
      end if;
    elsif g.status = 'anulada' or g.balance - new.amount > g.initial_amount then
      raise exception 'No se puede devolver ese importe a la tarjeta regalo %', g.code using errcode = 'P0001';
    end if;
    update public.gift_cards
       set balance = balance - new.amount,
           status = case when balance - new.amount = 0 then 'gastada' else 'activa' end
     where id = g.id;
    insert into public.gift_card_moves (gift_card_id, amount, kind, ticket_id, payment_id, created_by)
    values (g.id, -new.amount, case when new.amount > 0 then 'gasto' else 'devolucion' end, new.ticket_id, new.id, new.staff_id);
    return null;
  end if;

  if tg_op = 'DELETE' then
    if old.gift_card_id is null then return null; end if;
    select * into g from public.gift_cards where id = old.gift_card_id for update;
    if g.status <> 'anulada' then
      update public.gift_cards
         set balance = balance + old.amount,
             status = case when balance + old.amount = 0 then 'gastada' else 'activa' end
       where id = g.id;
      insert into public.gift_card_moves (gift_card_id, amount, kind, ticket_id, payment_id)
      values (g.id, old.amount, 'devolucion', old.ticket_id, old.id);
    end if;
    return null;
  end if;

  -- UPDATE: un cobro con tarjeta regalo no se edita; se borra y se vuelve a hacer
  if (old.gift_card_id is not null or new.gift_card_id is not null)
     and (old.amount is distinct from new.amount or old.method is distinct from new.method
          or old.gift_card_id is distinct from new.gift_card_id) then
    raise exception 'Un cobro con tarjeta regalo no se puede cambiar: bórralo y vuelve a cobrar' using errcode = 'P0001';
  end if;
  if new.method = 'tarjeta_regalo' and new.gift_card_id is null and old.method <> 'tarjeta_regalo' then
    raise exception 'Indica el código de la tarjeta regalo' using errcode = 'P0001';
  end if;
  return null;
end $$;
create trigger payments_gift_card after insert or update or delete on public.payments
  for each row execute function public.payments_gift_card();

-- Lo cobrado de cada ticket se mantiene solo
create or replace function public.ticket_recount_paid() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE','DELETE') and old.ticket_id is not null then
    update public.tickets set paid = coalesce((select sum(amount) from public.payments where ticket_id = old.ticket_id), 0) where id = old.ticket_id;
  end if;
  if tg_op in ('INSERT','UPDATE') and new.ticket_id is not null then
    update public.tickets set paid = coalesce((select sum(amount) from public.payments where ticket_id = new.ticket_id), 0) where id = new.ticket_id;
  end if;
  return null;
end $$;
create trigger payments_ticket_paid after insert or update or delete on public.payments
  for each row execute function public.ticket_recount_paid();

-- ─────────────────────────────────────────────
-- Crear un ticket de una vez (todo o nada)
--   p = {center_id, client_id, appointment_id, notes,
--        lines: [{kind, service_id, product_id, description, qty, unit_price, discount_pct, staff_id,
--                 gift: {beneficiary_name, beneficiary_phone, message, expires_at}}],
--        payments: [{method, amount, gift_code}]}
-- ─────────────────────────────────────────────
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
  v_center   uuid := nullif(p->>'center_id', '')::uuid;
  v_validity int;
begin
  if not public.is_staff() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if v_center is null then raise exception 'Falta el centro' using errcode = 'P0001'; end if;
  if jsonb_typeof(p->'lines') <> 'array' or jsonb_array_length(p->'lines') = 0 then
    raise exception 'El ticket está vacío' using errcode = 'P0001';
  end if;

  insert into public.tickets (center_id, client_id, appointment_id, notes)
  values (v_center, v_client, nullif(p->>'appointment_id', '')::uuid, nullif(trim(p->>'notes'), ''))
  returning id, number into v_ticket, v_number;

  select coalesce((value->>'gift_card_months')::int, 12) into v_validity from public.app_settings where key = 'crm';
  v_validity := coalesce(v_validity, 12);

  for v_line in select * from jsonb_array_elements(p->'lines') loop
    v_pos   := v_pos + 1;
    v_kind  := v_line->>'kind';
    v_qty   := coalesce(nullif(v_line->>'qty', '')::numeric, 1);
    v_price := coalesce(nullif(v_line->>'unit_price', '')::numeric, 0);
    v_disc  := coalesce(nullif(v_line->>'discount_pct', '')::numeric, 0);
    v_desc  := nullif(trim(v_line->>'description'), '');
    if v_price < 0 or v_qty <= 0 or v_disc < 0 or v_disc > 100 then
      raise exception 'Revisa las unidades, el precio y el descuento de la línea %', v_pos using errcode = 'P0001';
    end if;
    v_ltotal := round(v_qty * v_price * (1 - v_disc / 100), 2);
    v_card_id := null;

    if v_kind in ('medicina','estetica') then
      select coalesce(v_desc, name) into v_desc from public.services where id = (v_line->>'service_id')::uuid;
      if v_desc is null then raise exception 'No encuentro el tratamiento de la línea %', v_pos using errcode = 'P0001'; end if;
    elsif v_kind = 'producto' then
      select coalesce(v_desc, name) into v_desc from public.products where id = (v_line->>'product_id')::uuid;
      if v_desc is null then raise exception 'No encuentro el producto de la línea %', v_pos using errcode = 'P0001'; end if;
      insert into public.stock_moves (product_id, qty, reason, ticket_id, notes)
      values ((v_line->>'product_id')::uuid, -v_qty, 'venta', v_ticket, 'Ticket nº ' || v_number);
    elsif v_kind = 'tarjeta_regalo' then
      if v_qty <> 1 then raise exception 'Cada tarjeta regalo va en su propia línea' using errcode = 'P0001'; end if;
      if v_ltotal <= 0 then raise exception 'La tarjeta regalo necesita un importe' using errcode = 'P0001'; end if;
      v_has_gift := true;
      v_gift := coalesce(v_line->'gift', '{}'::jsonb);
      insert into public.gift_cards (code, initial_amount, balance, buyer_client_id, beneficiary_name, beneficiary_phone,
                                     message, expires_at, ticket_id)
      values (public.new_gift_code(), v_ltotal, v_ltotal, v_client, nullif(trim(v_gift->>'beneficiary_name'), ''),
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
            v_card_id, v_desc, v_qty, v_price, v_disc, v_ltotal, nullif(v_line->>'staff_id', '')::uuid);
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

-- Añade un cobro a un ticket (uso interno y para cobrar lo pendiente)
create or replace function public.ticket_add_payment(p_ticket uuid, p_pay jsonb, p_has_gift boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  t        public.tickets;
  v_amount numeric(10,2) := round(coalesce(nullif(p_pay->>'amount', '')::numeric, 0), 2);
  v_method text := coalesce(p_pay->>'method', 'tarjeta');
  v_card   uuid;
  v_code   text := upper(regexp_replace(coalesce(p_pay->>'gift_code', ''), '\s', '', 'g'));
begin
  if not public.is_staff() then raise exception 'No autorizado' using errcode = '42501'; end if;
  if v_amount = 0 then return; end if;
  if v_amount < 0 then raise exception 'Para devolver dinero, anula el ticket' using errcode = 'P0001'; end if;
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null then raise exception 'No encuentro el ticket' using errcode = 'P0001'; end if;
  if t.status = 'anulado' then raise exception 'El ticket está anulado' using errcode = 'P0001'; end if;

  if v_method = 'tarjeta_regalo' then
    if coalesce(p_has_gift, exists (select 1 from public.ticket_lines where ticket_id = p_ticket and kind = 'tarjeta_regalo')) then
      raise exception 'Una tarjeta regalo no se puede pagar con otra tarjeta regalo' using errcode = 'P0001';
    end if;
    select id into v_card from public.gift_cards where code = v_code;
    if v_card is null then raise exception 'No existe ninguna tarjeta regalo con el código %', v_code using errcode = 'P0001'; end if;
  end if;

  insert into public.payments (center_id, client_id, ticket_id, gift_card_id, concept, amount, method, notes)
  values (t.center_id, t.client_id, t.id, v_card, 'Ticket nº ' || t.number, v_amount, v_method, nullif(p_pay->>'notes', ''));

  if (select paid from public.tickets where id = p_ticket) > t.total then
    raise exception 'Se está cobrando más que lo pendiente del ticket' using errcode = 'P0001';
  end if;
end $$;

-- Anular un ticket: se devuelve el dinero, el stock y el saldo de las tarjetas usadas
create or replace function public.void_ticket(p_ticket uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  t public.tickets;
  l record;
begin
  if not public.is_admin() then raise exception 'Solo administración puede anular tickets' using errcode = '42501'; end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Escribe el motivo de la anulación' using errcode = 'P0001'; end if;
  select * into t from public.tickets where id = p_ticket for update;
  if t.id is null then raise exception 'No encuentro el ticket' using errcode = 'P0001'; end if;
  if t.status = 'anulado' then raise exception 'El ticket ya está anulado' using errcode = 'P0001'; end if;

  -- Tarjetas regalo vendidas en este ticket: solo si no se han empezado a gastar
  for l in select g.* from public.ticket_lines tl join public.gift_cards g on g.id = tl.gift_card_id where tl.ticket_id = p_ticket loop
    if l.balance < l.initial_amount then
      raise exception 'La tarjeta regalo % de este ticket ya se ha usado: no se puede anular', l.code using errcode = 'P0001';
    end if;
    update public.gift_cards set status = 'anulada', balance = 0 where id = l.id;
    insert into public.gift_card_moves (gift_card_id, amount, kind, ticket_id) values (l.id, -l.initial_amount, 'anulacion', p_ticket);
  end loop;

  -- Cobros (si la caja del día está cerrada, el cierre lo impide)
  delete from public.payments where ticket_id = p_ticket;

  -- Productos vuelven al stock
  for l in select product_id, qty from public.ticket_lines where ticket_id = p_ticket and kind = 'producto' and product_id is not null loop
    insert into public.stock_moves (product_id, qty, reason, ticket_id, notes)
    values (l.product_id, l.qty, 'devolucion', p_ticket, 'Anulación del ticket nº ' || t.number);
  end loop;

  update public.tickets set status = 'anulado', void_reason = trim(p_reason), voided_at = now() where id = p_ticket;
end $$;

revoke execute on function public.create_ticket(jsonb), public.ticket_add_payment(uuid, jsonb, boolean),
  public.void_ticket(uuid, text), public.new_gift_code() from public, anon;
grant execute on function public.create_ticket(jsonb), public.ticket_add_payment(uuid, jsonb, boolean),
  public.void_ticket(uuid, text) to authenticated;

-- ─────────────────────────────────────────────
-- Permisos
-- ─────────────────────────────────────────────
alter table public.client_notes     enable row level security;
alter table public.tickets          enable row level security;
alter table public.ticket_lines     enable row level security;
alter table public.gift_cards       enable row level security;
alter table public.gift_card_moves  enable row level security;

create policy cn_read    on public.client_notes for select to authenticated using (public.is_staff());
create policy cn_insert  on public.client_notes for insert to authenticated with check (public.is_staff() and author_id = auth.uid());
create policy cn_update  on public.client_notes for update to authenticated
  using (public.is_admin() or author_id = auth.uid()) with check (public.is_admin() or author_id = auth.uid());
create policy cn_delete  on public.client_notes for delete to authenticated using (public.is_admin() or author_id = auth.uid());

-- Tickets y tarjetas: se leen desde el CRM; se crean y anulan solo con las funciones de arriba
create policy tk_read    on public.tickets         for select to authenticated using (public.is_staff());
create policy tk_notes   on public.tickets         for update to authenticated using (public.is_staff()) with check (public.is_staff());
create policy tl_read    on public.ticket_lines    for select to authenticated using (public.is_staff());
create policy gc_read    on public.gift_cards      for select to authenticated using (public.is_staff());
create policy gc_update  on public.gift_cards      for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy gcm_read   on public.gift_card_moves for select to authenticated using (public.is_staff());

grant select, insert, update, delete on public.client_notes to authenticated;
grant select on public.tickets, public.ticket_lines, public.gift_cards, public.gift_card_moves to authenticated;
grant update (notes) on public.tickets to authenticated;
grant update (beneficiary_name, beneficiary_phone, message, expires_at, notes) on public.gift_cards to authenticated;

create trigger notes_touch before update on public.client_notes for each row execute function public.touch_updated_at();
create trigger audit_notes      after insert or update or delete on public.client_notes for each row execute function public.write_audit();
create trigger audit_tickets    after insert or update or delete on public.tickets      for each row execute function public.write_audit();
create trigger audit_gift_cards after insert or update or delete on public.gift_cards   for each row execute function public.write_audit();

-- ─────────────────────────────────────────────
-- Estadísticas: gastar una tarjeta regalo no es dinero nuevo (ya se cobró al venderla)
-- ─────────────────────────────────────────────
create or replace function public.stats_overview(p_from timestamptz, p_to timestamptz, p_center uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  with a as (
    select * from public.appointments
     where center_id = p_center and starts_at >= p_from and starts_at < p_to
  ), p as (
    select * from public.payments
     where center_id = p_center and paid_at >= p_from and paid_at < p_to
  ), pm as (
    select * from p where method <> 'tarjeta_regalo'
  ), tl as (
    select l.* from public.ticket_lines l join public.tickets t on t.id = l.ticket_id
     where t.center_id = p_center and t.status = 'valido' and t.created_at >= p_from and t.created_at < p_to
  )
  select jsonb_build_object(
    'appointments', (select count(*) from a where status <> 'cancelled'),
    'completed',    (select count(*) from a where status = 'completed'),
    'no_show',      (select count(*) from a where status = 'no_show'),
    'cancelled',    (select count(*) from a where status = 'cancelled'),
    'revenue',      coalesce((select sum(amount) from pm), 0),
    'payments',     (select count(*) from pm where amount > 0),
    'new_clients',  (select count(*) from public.clients where created_at >= p_from and created_at < p_to),
    'booked_minutes', coalesce((select sum(extract(epoch from (ends_at - starts_at)) / 60) from a where status not in ('cancelled','no_show')), 0),
    'by_source',    coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from a where status <> 'cancelled' group by source) x), '{}'),
    'by_method',    coalesce((select jsonb_object_agg(method, t) from (select method, sum(amount) t from p group by method) x), '{}'),
    'by_area',      coalesce((select jsonb_object_agg(kind, t) from (select kind, sum(total) t from tl group by kind) x), '{}'),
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
                      select (paid_at at time zone 'Europe/Madrid')::date as day, sum(amount) as revenue from pm group by 1) x), '[]')
  );
$$;
