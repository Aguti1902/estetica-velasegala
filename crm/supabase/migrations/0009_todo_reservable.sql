-- Todos los tratamientos del catálogo se pueden reservar desde la web y por WhatsApp (IA).
-- Si alguno no se quiere ofrecer, se desmarca en Ajustes → Tratamientos.
alter table public.services alter column online_booking set default true;
update public.services set online_booking = true where not online_booking;
