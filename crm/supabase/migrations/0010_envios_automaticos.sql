-- Envíos automáticos de WhatsApp por clínica: qué mensajes salen solos.
-- El recordatorio de la cita siempre sale; el resto se puede activar o desactivar.
alter table public.centers add column wa_auto jsonb not null default
  '{"pre": true, "post": true, "followup": true, "birthday": true, "reactivation": false}'::jsonb;

-- Para las cifras de WhatsApp
create index if not exists messages_center_created_idx on public.messages (center_id, created_at desc);
