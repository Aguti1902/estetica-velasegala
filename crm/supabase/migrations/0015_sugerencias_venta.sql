-- ═════════════════════════════════════════════════════════════
-- Sugerencias de venta
--   Con el historial de la clienta y lo que compran las demás, qué ofrecerle hoy:
--   renovar el bono, pasar de sesiones sueltas a bono, el producto para casa,
--   un producto que se le estará acabando, un tratamiento que combina o probar medicina estética.
-- ═════════════════════════════════════════════════════════════

create or replace function public.client_suggestions(p_client uuid, p_services uuid[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c        public.clients;
  v_out    jsonb := '[]';
  r        record;
  v_today  date := (now() at time zone 'Europe/Madrid')::date;
  v_svcs   uuid[];
begin
  select * into c from public.clients where id = p_client;
  if c.id is null or not public.in_center(c.center_id) then return '[]'; end if;

  -- Tratamientos de hoy (los del ticket o la cita) o, si no hay, los de su última visita
  v_svcs := coalesce(nullif(p_services, '{}'), array(
    select tl.service_id from public.ticket_lines tl join public.tickets t on t.id = tl.ticket_id
     where t.client_id = c.id and t.status = 'valido' and tl.service_id is not null
     order by t.created_at desc limit 2));

  -- 1. Bono que se acaba
  for r in select cp.id, cp.name, cp.sessions_total - cp.sessions_used as left_, cp.package_type_id, pt.price
             from public.client_packages cp left join public.package_types pt on pt.id = cp.package_type_id
            where cp.client_id = c.id and cp.status = 'active' and (cp.expires_at is null or cp.expires_at >= v_today)
              and cp.sessions_total - cp.sessions_used <= 1 loop
    v_out := v_out || jsonb_build_object('kind', 'renovar_bono', 'priority', 1,
      'title', 'Renovar el ' || lower(left(r.name, 1)) || substr(r.name, 2),
      'detail', case when r.left_ = 0 then 'Ya lo ha gastado entero' else 'Le queda 1 sesión: si lo renueva hoy, no pierde el ritmo' end,
      'action', jsonb_build_object('type', 'bono', 'id', r.package_type_id, 'price', r.price));
  end loop;

  -- 2. De sesiones sueltas a bono
  for r in select s.id, s.name, s.price, pt.id as pt_id, pt.name as pt_name, pt.sessions, pt.price as pt_price, count(*) as n
             from public.ticket_lines tl join public.tickets t on t.id = tl.ticket_id
             join public.services s on s.id = tl.service_id
             join public.package_types pt on pt.service_id = s.id and pt.active and pt.price is not null
            where t.client_id = c.id and t.status = 'valido' and t.created_at > now() - interval '180 days' and tl.unit_price > 0
              and not exists (select 1 from public.client_packages cp where cp.client_id = c.id and cp.service_id = s.id and cp.status = 'active')
            group by s.id, s.name, s.price, pt.id, pt.name, pt.sessions, pt.price
           having count(*) >= 2 and pt.sessions * s.price - pt.price > 0
            order by count(*) desc limit 1 loop
    v_out := v_out || jsonb_build_object('kind', 'pasar_a_bono', 'priority', 2,
      'title', r.pt_name,
      'detail', 'Paga ' || r.n || ' sesiones sueltas de ' || lower(r.name) || ': con el bono se ahorra ' || replace(public.fmt_amount(r.sessions * r.price - r.pt_price), '.', ',') || ' €',
      'action', jsonb_build_object('type', 'bono', 'id', r.pt_id, 'price', r.pt_price));
  end loop;

  -- 3. El producto para casa que más compran las clientas de este tratamiento
  for r in with base as (
             select distinct t.id from public.tickets t join public.ticket_lines tl on tl.ticket_id = t.id
              where t.center_id = c.center_id and t.status = 'valido' and tl.service_id = any (v_svcs) and t.created_at > now() - interval '365 days')
           select p.id, p.name, p.sale_price, count(distinct tl.ticket_id)::numeric / nullif((select count(*) from base), 0) as share
             from base join public.ticket_lines tl on tl.ticket_id = base.id join public.products p on p.id = tl.product_id
            where p.active and p.for_sale and p.stock > 0
              and not exists (select 1 from public.ticket_lines x join public.tickets y on y.id = x.ticket_id
                               where y.client_id = c.id and x.product_id = p.id and y.created_at > now() - interval '60 days')
            group by p.id, p.name, p.sale_price
            order by 4 desc limit 1 loop
    if r.share >= 0.08 then
      v_out := v_out || jsonb_build_object('kind', 'producto_casa', 'priority', 3,
        'title', r.name, 'detail', 'Lo compra el ' || round(r.share * 100) || ' % de las clientas de este tratamiento',
        'action', jsonb_build_object('type', 'product', 'id', r.id, 'price', r.sale_price));
    end if;
  end loop;

  -- 4. Un producto que se le estará acabando (lo compró hace 6-16 semanas y no ha repetido)
  for r in select p.id, p.name, p.sale_price, max(t.created_at) as last_at
             from public.ticket_lines tl join public.tickets t on t.id = tl.ticket_id join public.products p on p.id = tl.product_id
            where t.client_id = c.id and t.status = 'valido' and p.active and p.for_sale
            group by p.id, p.name, p.sale_price
           having max(t.created_at) between now() - interval '112 days' and now() - interval '42 days'
            order by max(t.created_at) limit 1 loop
    v_out := v_out || jsonb_build_object('kind', 'reponer', 'priority', 3,
      'title', r.name, 'detail', 'Lo compró hace ' || floor(extract(epoch from now() - r.last_at) / 604800) || ' semanas: se le estará acabando',
      'action', jsonb_build_object('type', 'product', 'id', r.id, 'price', r.sale_price));
  end loop;

  -- 5. Nunca ha probado medicina estética: valoración con la doctora
  if not exists (select 1 from public.ticket_lines tl join public.tickets t on t.id = tl.ticket_id where t.client_id = c.id and tl.kind = 'medicina')
     and (select count(*) from public.tickets t where t.client_id = c.id and t.status = 'valido') >= 3 then
    for r in select s.id, s.name, s.price from public.services s
              where s.center_id = c.center_id and s.active and s.area = 'medicina' and (s.name ilike '%valoraci%' or s.name ilike '%primera visita%')
              order by s.price nulls first limit 1 loop
      v_out := v_out || jsonb_build_object('kind', 'medicina', 'priority', 4,
        'title', r.name, 'detail', 'Viene a menudo y nunca ha probado medicina estética' || case when coalesce(r.price, 0) = 0 then ': la valoración es gratis' else '' end,
        'action', jsonb_build_object('type', 'service', 'id', r.id, 'price', r.price));
    end loop;
  end if;

  -- 6. El tratamiento que más combinan las demás con el de hoy y ella no ha probado
  for r in with mine as (select distinct tl.service_id from public.ticket_lines tl join public.tickets t on t.id = tl.ticket_id where t.client_id = c.id and tl.service_id is not null),
           buyers as (select distinct t.client_id from public.tickets t join public.ticket_lines tl on tl.ticket_id = t.id
                       where t.center_id = c.center_id and t.status = 'valido' and tl.service_id = any (v_svcs) and t.client_id <> c.id)
           select s.id, s.name, s.price, count(distinct t.client_id)::numeric / nullif((select count(*) from buyers), 0) as share
             from buyers b join public.tickets t on t.client_id = b.client_id and t.status = 'valido'
             join public.ticket_lines tl on tl.ticket_id = t.id join public.services s on s.id = tl.service_id
            where s.active and s.price > 0 and not (s.id = any (v_svcs)) and s.id not in (select service_id from mine)
            group by s.id, s.name, s.price order by 4 desc limit 1 loop
    if r.share >= 0.2 then
      v_out := v_out || jsonb_build_object('kind', 'combina', 'priority', 5,
        'title', r.name, 'detail', 'El ' || round(r.share * 100) || ' % de las clientas con su tratamiento también se lo hace',
        'action', jsonb_build_object('type', 'service', 'id', r.id, 'price', r.price));
    end if;
  end loop;

  return coalesce((select jsonb_agg(y.x order by (y.x->>'priority')::int) from (select x from jsonb_array_elements(v_out) x order by (x->>'priority')::int limit 4) y), '[]');
end $$;

-- Oportunidades de un día: la mejor sugerencia para cada clienta con cita
create or replace function public.day_opportunities(p_center uuid, p_day date)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('appointment_id', a.id, 'starts_at', a.starts_at, 'client_id', a.client_id,
           'client_name', c.full_name, 'service', s.name, 'suggestion', sug->0) order by a.starts_at), '[]')
    from public.appointments a
    join public.clients c on c.id = a.client_id
    left join public.services s on s.id = a.service_id
    cross join lateral (select public.client_suggestions(a.client_id, array[a.service_id]) as sug) x
   where public.in_center(p_center) and a.center_id = p_center and a.status in ('pending', 'confirmed')
     and (a.starts_at at time zone 'Europe/Madrid')::date = p_day
     and jsonb_array_length(sug) > 0
$$;

revoke execute on function public.client_suggestions(uuid, uuid[]), public.day_opportunities(uuid, date) from public, anon;
grant execute on function public.client_suggestions(uuid, uuid[]), public.day_opportunities(uuid, date) to authenticated;
