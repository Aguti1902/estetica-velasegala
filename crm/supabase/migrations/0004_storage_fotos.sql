-- Almacén privado de fotos de antes y después (solo admin y profesionales)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 10485760, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;

create policy fotos_read on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.can_see_health());
create policy fotos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.can_see_health());
create policy fotos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and public.is_admin());
