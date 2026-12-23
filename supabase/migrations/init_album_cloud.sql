create extension if not exists pgcrypto;

create table if not exists public.albums (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  content jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

drop trigger if exists albums_set_updated_at on public.albums;
create trigger albums_set_updated_at
before update on public.albums
for each row
execute function public.set_updated_at();

alter table public.albums enable row level security;

drop policy if exists albums_public_read on public.albums;
create policy albums_public_read
on public.albums
for select
to public
using (true);

drop policy if exists albums_public_insert on public.albums;
create policy albums_public_insert
on public.albums
for insert
to public
with check (true);

drop policy if exists albums_public_update on public.albums;
create policy albums_public_update
on public.albums
for update
to public
using (true)
with check (true);

-- Permisos a nivel de tabla para el rol público del frontend (anon).
-- En proyectos nuevos de Supabase estos permisos no se conceden por defecto,
-- así que sin estos GRANT la API responde "permission denied for table albums".
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.albums to anon, authenticated;

insert into storage.buckets (id, name, public)
values ('album-media', 'album-media', true)
on conflict (id) do update
set public = excluded.public;

drop policy if exists album_media_public_read on storage.objects;
create policy album_media_public_read
on storage.objects
for select
to public
using (bucket_id = 'album-media');

drop policy if exists album_media_public_insert on storage.objects;
create policy album_media_public_insert
on storage.objects
for insert
to public
with check (bucket_id = 'album-media');

drop policy if exists album_media_public_update on storage.objects;
create policy album_media_public_update
on storage.objects
for update
to public
using (bucket_id = 'album-media')
with check (bucket_id = 'album-media');

drop policy if exists album_media_public_delete on storage.objects;
create policy album_media_public_delete
on storage.objects
for delete
to public
using (bucket_id = 'album-media');
