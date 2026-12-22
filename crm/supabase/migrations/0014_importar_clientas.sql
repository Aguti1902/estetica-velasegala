-- ═════════════════════════════════════════════════════════════
-- Traspaso de clientas (desde Gesden u otro programa)
--   · Solo administración, en la clínica que tenga abierta
--   · Se salta las que ya existen (mismo teléfono o mismo email en esa clínica)
--   · Las observaciones del programa anterior pasan a una anotación fijada
-- ═════════════════════════════════════════════════════════════

alter table public.clients add column external_ref text;   -- número de ficha en el programa anterior
create index clients_external_ref_idx on public.clients (center_id, external_ref) where external_ref is not null;

create or replace function public.import_clients(p_center uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r          jsonb;
  v_name     text;
  v_phone    text;
  v_email    text;
  v_id       uuid;
  v_new      int := 0;
  v_dup      int := 0;
  v_bad      int := 0;
  v_errors   jsonb := '[]';
  v_n        int := 0;
begin
  if not public.admin_in(p_center) then raise exception 'Solo administración puede importar clientas' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'Se importan como mucho 1000 clientas de cada vez' using errcode = 'P0001';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_n := v_n + 1;
    v_name  := nullif(regexp_replace(trim(coalesce(r->>'full_name', '')), '\s+', ' ', 'g'), '');
    v_phone := nullif(trim(coalesce(r->>'phone', '')), '');
    v_email := nullif(lower(trim(coalesce(r->>'email', ''))), '');
    if v_name is null or length(v_name) < 2 then
      v_bad := v_bad + 1; v_errors := v_errors || jsonb_build_object('fila', r->>'row', 'motivo', 'sin nombre'); continue;
    end if;
    if exists (select 1 from public.clients c where c.center_id = p_center and not c.archived
                and ((v_phone is not null and c.phone = v_phone) or (v_email is not null and lower(c.email) = v_email)
                     or (nullif(r->>'external_ref', '') is not null and c.external_ref = r->>'external_ref'))) then
      v_dup := v_dup + 1; continue;
    end if;
    begin
      insert into public.clients (center_id, full_name, phone, email, birth_date, tax_id, billing_address, source, external_ref,
                                  whatsapp_opt_in, marketing_opt_in, created_at)
      values (p_center, v_name, v_phone, v_email, nullif(r->>'birth_date', '')::date, nullif(upper(trim(r->>'tax_id')), ''),
              nullif(trim(r->>'address'), ''), 'otro', nullif(trim(r->>'external_ref'), ''),
              coalesce((r->>'whatsapp_opt_in')::boolean, true), coalesce((r->>'marketing_opt_in')::boolean, false),
              coalesce(nullif(r->>'created_at', '')::timestamptz, now()))
      returning id into v_id;
      if nullif(trim(r->>'notes'), '') is not null then
        insert into public.client_notes (client_id, body, pinned, author_id) values (v_id, 'Del programa anterior: ' || trim(r->>'notes'), true, auth.uid());
      end if;
      v_new := v_new + 1;
    exception when others then
      v_bad := v_bad + 1;
      v_errors := v_errors || jsonb_build_object('fila', r->>'row', 'motivo', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('nuevas', v_new, 'repetidas', v_dup, 'con_error', v_bad, 'errores', v_errors);
end $$;
revoke execute on function public.import_clients(uuid, jsonb) from public, anon;
grant execute on function public.import_clients(uuid, jsonb) to authenticated;
