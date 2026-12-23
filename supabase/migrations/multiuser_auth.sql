-- ============================================================================
-- Fase 2 · Multiusuario con Supabase Auth
-- ----------------------------------------------------------------------------
-- Este script añade:
--   1. profiles: datos básicos de cada usuario (nombre, apellidos, avatar).
--   2. albums: dueño por usuario (user_id) + RLS auth.uid() = user_id.
--   3. Storage: carpetas por usuario con escritura restringida al dueño.
--
-- Ejecútalo DESPUÉS de init_album_cloud.sql (Supabase Studio → SQL Editor).
--
-- Transición: mientras el frontend se adapta (Fase 4), se mantiene el acceso
-- al álbum heredado (user_id NULL y ruta de medios "album-principal/...") para
-- no romper la app. Esas políticas están marcadas como TRANSITORIO y se
-- eliminan en la Fase 5, cuando el álbum se asigne a una cuenta.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Perfiles de usuario
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  avatar_url text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.profiles enable row level security;

-- Cada usuario solo puede ver y editar su propio perfil.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (auth.uid() = id);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

-- Crea automáticamente el perfil al registrarse un usuario nuevo.
-- Cubre tanto el alta por correo (first_name/last_name) como por Google
-- (given_name/family_name y avatar_url).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, first_name, last_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'first_name', new.raw_user_meta_data->>'given_name', ''),
    coalesce(new.raw_user_meta_data->>'last_name', new.raw_user_meta_data->>'family_name', ''),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Perfil para los usuarios que ya existían antes de esta migración.
insert into public.profiles (id, first_name, last_name)
select
  id,
  coalesce(raw_user_meta_data->>'first_name', raw_user_meta_data->>'given_name', ''),
  coalesce(raw_user_meta_data->>'last_name', raw_user_meta_data->>'family_name', '')
from auth.users
on conflict (id) do nothing;

grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- ---------------------------------------------------------------------------
-- 2) Álbumes por usuario
-- ---------------------------------------------------------------------------
alter table public.albums
  add column if not exists user_id uuid references auth.users(id) on delete cascade;
-- Los álbumes nuevos heredan automáticamente el dueño de la sesión.
alter table public.albums alter column user_id set default auth.uid();
-- Campos para listar álbumes en el panel sin abrir todo el contenido.
alter table public.albums add column if not exists title text not null default '';
alter table public.albums add column if not exists cover_image text;

create index if not exists albums_user_id_idx on public.albums (user_id);

alter table public.albums enable row level security;

-- Se retiran las políticas públicas de la etapa anterior.
drop policy if exists albums_public_read on public.albums;
drop policy if exists albums_public_insert on public.albums;
drop policy if exists albums_public_update on public.albums;

-- Regla base: cada usuario solo ve y edita sus propios álbumes.
drop policy if exists albums_owner_select on public.albums;
create policy albums_owner_select on public.albums
  for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists albums_owner_insert on public.albums;
create policy albums_owner_insert on public.albums
  for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists albums_owner_update on public.albums;
create policy albums_owner_update on public.albums
  for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists albums_owner_delete on public.albums;
create policy albums_owner_delete on public.albums
  for delete to authenticated
  using (auth.uid() = user_id);

-- TRANSITORIO (se elimina en la Fase 5): acceso al álbum heredado sin dueño.
drop policy if exists albums_legacy_select on public.albums;
create policy albums_legacy_select on public.albums
  for select to authenticated
  using (user_id is null);

drop policy if exists albums_legacy_update on public.albums;
create policy albums_legacy_update on public.albums
  for update to authenticated
  using (user_id is null)
  with check (user_id is null);

drop policy if exists albums_legacy_delete on public.albums;
create policy albums_legacy_delete on public.albums
  for delete to authenticated
  using (user_id is null);

grant select, insert, update, delete on public.albums to authenticated;
revoke all on public.albums from anon;

-- ---------------------------------------------------------------------------
-- 3) Storage por usuario
-- ---------------------------------------------------------------------------
-- Bucket de medios de los álbumes (imágenes y audio) y bucket de avatares.
-- Lectura pública (la app usa URLs públicas); escritura solo en la carpeta
-- del propio usuario: {user_id}/{album_id}/... y {user_id}/avatar.webp.
insert into storage.buckets (id, name, public)
values ('album-media', 'album-media', true)
on conflict (id) do update set public = excluded.public;

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = excluded.public;

-- Lectura para ambos buckets (necesario para mostrar las imágenes).
drop policy if exists album_media_public_read on storage.objects;
create policy album_media_public_read on storage.objects
  for select to public
  using (bucket_id in ('album-media', 'avatars'));

-- Medios de álbumes: escritura reservada a la carpeta del usuario.
drop policy if exists album_media_public_insert on storage.objects;
drop policy if exists album_media_public_update on storage.objects;
drop policy if exists album_media_public_delete on storage.objects;

drop policy if exists album_media_owner_insert on storage.objects;
create policy album_media_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'album-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists album_media_owner_update on storage.objects;
create policy album_media_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'album-media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'album-media' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists album_media_owner_delete on storage.objects;
create policy album_media_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'album-media' and (storage.foldername(name))[1] = auth.uid()::text);

-- Avatares: escritura reservada a la carpeta del usuario.
drop policy if exists avatars_owner_insert on storage.objects;
create policy avatars_owner_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_owner_update on storage.objects;
create policy avatars_owner_update on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists avatars_owner_delete on storage.objects;
create policy avatars_owner_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- TRANSITORIO (se elimina en la Fase 5): permitir la ruta heredada del álbum
-- compartido ("album-principal/...") mientras el frontend se migra en la Fase 4.
drop policy if exists album_media_legacy_insert on storage.objects;
create policy album_media_legacy_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'album-media' and name like 'album-principal/%');

drop policy if exists album_media_legacy_update on storage.objects;
create policy album_media_legacy_update on storage.objects
  for update to authenticated
  using (bucket_id = 'album-media' and name like 'album-principal/%')
  with check (bucket_id = 'album-media' and name like 'album-principal/%');

drop policy if exists album_media_legacy_delete on storage.objects;
create policy album_media_legacy_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'album-media' and name like 'album-principal/%');
