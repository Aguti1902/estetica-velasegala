-- ═════════════════════════════════════════════════════════════
-- Reserva online desde la web de cada clínica
--   · Cada tratamiento decide si se puede reservar desde la web.
--   · Las reservas entran con origen «web» en la agenda de su clínica.
-- ═════════════════════════════════════════════════════════════
alter table public.services
  add column online_booking     boolean not null default false,
  add column online_description text;

-- Para limitar abusos: reservas web recientes de un teléfono en una clínica
create index appointments_web_idx on public.appointments (center_id, source, created_at) where source = 'web';
