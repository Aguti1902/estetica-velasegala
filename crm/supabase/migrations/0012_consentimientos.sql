-- ═════════════════════════════════════════════════════════════
-- Consentimientos informados con firma
--   · Plantillas por clínica, asociadas a los tratamientos que las necesitan
--   · La clienta firma en la pantalla (móvil o tablet); se guarda el texto exacto que firmó
--   · Una vez firmado no se cambia: solo se puede revocar (queda constancia)
-- ═════════════════════════════════════════════════════════════

create table public.consent_templates (
  id           uuid primary key default gen_random_uuid(),
  center_id    uuid not null references public.centers(id) on delete cascade,
  title        text not null check (length(trim(title)) > 1),
  body         text not null check (length(trim(body)) > 20),
  service_ids  uuid[] not null default '{}',     -- tratamientos que lo necesitan
  version      int not null default 1,
  active       boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index consent_templates_center_idx on public.consent_templates (center_id);

-- Si cambia el texto, sube la versión: las clientas tendrán que volver a firmar
create or replace function public.consent_template_version() returns trigger
language plpgsql as $$
begin
  if new.body is distinct from old.body or new.title is distinct from old.title then new.version := old.version + 1; end if;
  new.updated_at := now();
  return new;
end $$;
create trigger consent_template_version before update on public.consent_templates for each row execute function public.consent_template_version();

create table public.client_consents (
  id               uuid primary key default gen_random_uuid(),
  client_id        uuid not null references public.clients(id) on delete cascade,
  center_id        uuid not null references public.centers(id),
  template_id      uuid references public.consent_templates(id) on delete set null,
  template_version int not null,
  title            text not null,
  body             text not null,                  -- el texto exacto que firmó
  signed_name      text not null,
  signature        text not null check (signature like 'data:image/png;base64,%' and length(signature) < 400000),
  appointment_id   uuid references public.appointments(id) on delete set null,
  signed_at        timestamptz not null default now(),
  witness_id       uuid default auth.uid() references public.staff(id) on delete set null,
  revoked_at       timestamptz,
  revoke_reason    text
);
create index client_consents_client_idx on public.client_consents (client_id, signed_at desc);

create or replace function public.client_consents_frozen() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - 'revoked_at' - 'revoke_reason' - 'appointment_id' - 'template_id')
     is distinct from (to_jsonb(old) - 'revoked_at' - 'revoke_reason' - 'appointment_id' - 'template_id') then
    raise exception 'Un consentimiento firmado no se puede cambiar' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger client_consents_frozen before update on public.client_consents for each row execute function public.client_consents_frozen();

-- Firmar: guarda el texto de la plantilla con el nombre de la clienta
create or replace function public.sign_consent(p_client uuid, p_template uuid, p_signature text, p_signed_name text, p_appointment uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  t  public.consent_templates;
  c  public.clients;
  v_id uuid;
begin
  select * into c from public.clients where id = p_client;
  if c.id is null or not public.in_center(c.center_id) then raise exception 'No encuentro la clienta' using errcode = 'P0001'; end if;
  select * into t from public.consent_templates where id = p_template and center_id = c.center_id and active;
  if t.id is null then raise exception 'No encuentro ese consentimiento' using errcode = 'P0001'; end if;
  if nullif(trim(p_signed_name), '') is null then raise exception 'Falta el nombre de quien firma' using errcode = 'P0001'; end if;
  if p_signature is null or p_signature not like 'data:image/png;base64,%' or length(p_signature) < 1500 then
    raise exception 'Falta la firma' using errcode = 'P0001';
  end if;
  insert into public.client_consents (client_id, center_id, template_id, template_version, title, body, signed_name, signature, appointment_id)
  values (c.id, c.center_id, t.id, t.version, t.title, replace(t.body, '{clienta}', c.full_name), trim(p_signed_name), p_signature, p_appointment)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.revoke_consent(p_consent uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if nullif(trim(p_reason), '') is null then raise exception 'Escribe el motivo' using errcode = 'P0001'; end if;
  update public.client_consents set revoked_at = now(), revoke_reason = trim(p_reason)
   where id = p_consent and revoked_at is null and public.in_center(center_id);
  if not found then raise exception 'No encuentro ese consentimiento' using errcode = 'P0001'; end if;
end $$;

-- ¿Qué consentimientos le faltan a una clienta para un tratamiento? (los que no ha firmado en su versión actual)
create or replace function public.missing_consents(p_client uuid, p_service uuid)
returns table (template_id uuid, title text)
language sql stable security definer set search_path = public as $$
  select t.id, t.title
    from public.consent_templates t
    join public.clients c on c.id = p_client and c.center_id = t.center_id
   where t.active and p_service = any (t.service_ids) and public.in_center(c.center_id)
     and not exists (select 1 from public.client_consents x
                      where x.client_id = p_client and x.template_id = t.id and x.template_version = t.version and x.revoked_at is null)
$$;

alter table public.consent_templates enable row level security;
alter table public.client_consents   enable row level security;
create policy ct_read  on public.consent_templates for select to authenticated using (public.in_center(center_id));
create policy ct_write on public.consent_templates for all    to authenticated using (public.admin_in(center_id)) with check (public.admin_in(center_id));
create policy cc_read  on public.client_consents   for select to authenticated using (public.in_center(center_id));
grant select, insert, update, delete on public.consent_templates to authenticated;
grant select on public.client_consents to authenticated;
revoke execute on function public.sign_consent(uuid, uuid, text, text, uuid), public.revoke_consent(uuid, text),
  public.missing_consents(uuid, uuid) from public, anon;
grant execute on function public.sign_consent(uuid, uuid, text, text, uuid), public.revoke_consent(uuid, text),
  public.missing_consents(uuid, uuid) to authenticated;
