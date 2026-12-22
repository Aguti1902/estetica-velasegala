-- ═════════════════════════════════════════════════════════════
-- Presupuestos
--   · Tratamientos y productos con precio, descuento, validez y plan de pagos a plazos
--   · La clienta lo acepta firmando en la pantalla (queda guardado tal y como lo aceptó)
--   · Al hacer el tratamiento se convierte en ticket; los plazos se cobran contra ese ticket
-- ═════════════════════════════════════════════════════════════

create table public.quotes (
  id             uuid primary key default gen_random_uuid(),
  number         bigint generated always as identity unique,
  center_id      uuid not null references public.centers(id),
  client_id      uuid not null references public.clients(id) on delete cascade,
  title          text not null default 'Presupuesto',
  lines          jsonb not null check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) > 0),
  total          numeric(10,2) not null check (total >= 0),
  installments   jsonb not null default '[]',   -- [{ due: 'AAAA-MM-DD', amount }]
  valid_until    date,
  notes          text,
  status         text not null default 'pendiente' check (status in ('pendiente', 'aceptado', 'rechazado', 'convertido')),
  accepted_at    timestamptz,
  accepted_name  text,
  signature      text check (signature is null or (signature like 'data:image/png;base64,%' and length(signature) < 400000)),
  ticket_id      uuid references public.tickets(id) on delete set null,
  created_by     uuid default auth.uid() references public.staff(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index quotes_client_idx on public.quotes (client_id, created_at desc);
create index quotes_center_idx on public.quotes (center_id, status);

-- La clienta y el presupuesto, de la misma clínica; una vez aceptado, lo firmado no se toca
create or replace function public.quotes_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.client_id is distinct from old.client_id then
    perform public.assert_center(new.center_id, public.client_center(new.client_id), 'La clienta');
  end if;
  if tg_op = 'UPDATE' and old.accepted_at is not null and
     (new.lines, new.total, new.installments, new.accepted_at, new.signature, new.accepted_name)
       is distinct from (old.lines, old.total, old.installments, old.accepted_at, old.signature, old.accepted_name) then
    raise exception 'Este presupuesto ya está aceptado y firmado: haz uno nuevo si cambia algo' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger quotes_guard before insert or update on public.quotes for each row execute function public.quotes_guard();

create or replace function public.accept_quote(p_quote uuid, p_signature text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if q.id is null or not public.in_center(q.center_id) then raise exception 'No encuentro el presupuesto' using errcode = 'P0001'; end if;
  if q.status <> 'pendiente' then raise exception 'Este presupuesto ya no está pendiente' using errcode = 'P0001'; end if;
  if q.valid_until is not null and q.valid_until < (now() at time zone 'Europe/Madrid')::date then
    raise exception 'El presupuesto caducó el %: haz uno nuevo', to_char(q.valid_until, 'DD/MM/YYYY') using errcode = 'P0001';
  end if;
  if nullif(trim(p_name), '') is null then raise exception 'Falta el nombre de quien acepta' using errcode = 'P0001'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or length(p_signature) < 1500 then
    raise exception 'Falta la firma' using errcode = 'P0001';
  end if;
  update public.quotes set status = 'aceptado', accepted_at = now(), accepted_name = trim(p_name), signature = p_signature where id = p_quote;
end $$;

-- Al hacer el ticket del presupuesto
create or replace function public.quote_to_ticket(p_quote uuid, p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.quotes q set status = 'convertido', ticket_id = p_ticket
   where q.id = p_quote and public.in_center(q.center_id)
     and exists (select 1 from public.tickets t where t.id = p_ticket and t.center_id = q.center_id);
  if not found then raise exception 'No encuentro el presupuesto o el ticket' using errcode = 'P0001'; end if;
end $$;

alter table public.quotes enable row level security;
create policy quotes_read   on public.quotes for select to authenticated using (public.in_center(center_id));
create policy quotes_insert on public.quotes for insert to authenticated with check (public.in_center(center_id));
create policy quotes_update on public.quotes for update to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));
create policy quotes_delete on public.quotes for delete to authenticated using (public.in_center(center_id) and accepted_at is null);
grant select, insert, update, delete on public.quotes to authenticated;
revoke execute on function public.accept_quote(uuid, text, text), public.quote_to_ticket(uuid, uuid) from public, anon;
grant execute on function public.accept_quote(uuid, text, text), public.quote_to_ticket(uuid, uuid) to authenticated;
