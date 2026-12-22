-- IA de WhatsApp: una asistente que contesta el WhatsApp oficial de cada clínica.
-- Responde dudas con la información de la clínica, busca huecos, reserva, cambia o cancela
-- citas de la propia clienta y pasa la conversación a recepción cuando hace falta una persona.

-- Por clínica: si está activa y lo que tiene que saber además de tratamientos y horarios
alter table public.centers
  add column ai_enabled boolean not null default false,
  add column ai_info text,               -- preguntas frecuentes, formas de pago, parking, política de cancelación…
  add column ai_settings jsonb not null default '{}'::jsonb; -- {pause_hours, max_replies_per_day, book_new_clients}

-- Mensajes que ha escrito la IA
alter table public.messages add column by_ai boolean not null default false;
create index messages_phone_idx on public.messages (center_id, phone, created_at desc);

-- Una conversación por teléfono y clínica: quién la lleva y si necesita a una persona
create table public.wa_conversations (
  id               uuid primary key default gen_random_uuid(),
  center_id        uuid not null references public.centers(id) on delete cascade,
  phone            text not null,
  client_id        uuid references public.clients(id) on delete set null,
  ai_paused_until  timestamptz,          -- recepción ha tomado la conversación: la IA no contesta hasta entonces
  needs_human      boolean not null default false,
  handoff_reason   text,
  handoff_at       timestamptz,
  last_in_at       timestamptz,
  updated_at       timestamptz not null default now(),
  unique (center_id, phone)
);
create index wa_conv_needs_idx on public.wa_conversations (center_id) where needs_human;

alter table public.wa_conversations enable row level security;
create policy wa_conv_read  on public.wa_conversations for select to authenticated using (public.in_center(center_id));
create policy wa_conv_write on public.wa_conversations for update to authenticated using (public.in_center(center_id)) with check (public.in_center(center_id));
grant select, update on public.wa_conversations to authenticated;

-- La conversación no puede apuntar a una clienta de otra clínica
create or replace function public.wa_conv_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.client_id is not null and not exists (select 1 from public.clients c where c.id = new.client_id and c.center_id = new.center_id) then
    raise exception 'La clienta no es de esta clínica';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger wa_conv_check before insert or update on public.wa_conversations for each row execute function public.wa_conv_check();

-- Desde el CRM solo se puede cambiar quién lleva la conversación, no reescribir su historia
create or replace function public.wa_conv_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and (new.center_id <> old.center_id or new.phone <> old.phone or new.client_id is distinct from old.client_id
     or new.last_in_at is distinct from old.last_in_at) then
    raise exception 'Solo se puede pausar o devolver la conversación a la IA';
  end if;
  return new;
end $$;
create trigger wa_conv_guard before update on public.wa_conversations for each row execute function public.wa_conv_guard();
