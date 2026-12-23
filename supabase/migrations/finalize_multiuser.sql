-- ============================================================================
-- Fase 5 · Cierre del modo multiusuario
-- ----------------------------------------------------------------------------
-- Este script:
--   1. Asigna el/los álbumes heredados (user_id null) a tu cuenta.
--   2. Elimina las políticas TRANSITORIO y las antiguas públicas que ya no
--      hacen falta (el álbum compartido por slug ha dejado de existir).
--   3. Refuerza la propiedad: albums.user_id pasa a NOT NULL si ya no quedan
--      álbumes sin dueño.
--
-- Requisitos: haber ejecutado init_album_cloud.sql y multiuser_auth.sql, y
-- tener ya creada tu cuenta (Google o correo).
--
-- Ejecútalo en Supabase Studio → SQL Editor.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Asigna los álbumes heredados a tu cuenta
-- ---------------------------------------------------------------------------
do $$
declare
  v_owner_email text := 'juandavidcifuenteslectamo@gmail.com';
  v_owner_id uuid;
  v_albums int;
begin
  select id into v_owner_id from auth.users where lower(email) = lower(v_owner_email);
  if v_owner_id is null then
    raise exception 'No existe ninguna cuenta con el correo %. Revisa v_owner_email.', v_owner_email;
  end if;

  update public.albums set user_id = v_owner_id where user_id is null;
  get diagnostics v_albums = row_count;
  raise notice '% álbum(es) heredado(s) asignados a % (%)', v_albums, v_owner_email, v_owner_id;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Retira las políticas heredadas y públicas
-- ---------------------------------------------------------------------------
-- Álbumes: fuera las de "sin dueño" (TRANSITORIO) y las públicas antiguas.
drop policy if exists albums_legacy_select on public.albums;
drop policy if exists albums_legacy_update on public.albums;
drop policy if exists albums_legacy_delete on public.albums;
drop policy if exists albums_public_read on public.albums;
drop policy if exists albums_public_insert on public.albums;
drop policy if exists albums_public_update on public.albums;
drop policy if exists albums_public_delete on public.albums;

-- Storage: fuera las de la ruta heredada "album-principal/..." y las públicas
-- de escritura. La lectura pública se mantiene a propósito, porque la app
-- muestra las imágenes con URLs públicas del bucket.
drop policy if exists album_media_legacy_insert on storage.objects;
drop policy if exists album_media_legacy_update on storage.objects;
drop policy if exists album_media_legacy_delete on storage.objects;
drop policy if exists album_media_public_insert on storage.objects;
drop policy if exists album_media_public_update on storage.objects;
drop policy if exists album_media_public_delete on storage.objects;

-- El rol anónimo ya no necesita acceso a las tablas.
revoke all on public.albums from anon;
revoke all on public.profiles from anon;

-- ---------------------------------------------------------------------------
-- 3) Refuerza la propiedad (albums.user_id NOT NULL)
-- ---------------------------------------------------------------------------
do $$
declare
  v_pending int;
begin
  select count(*) into v_pending from public.albums where user_id is null;
  if v_pending = 0 then
    execute 'alter table public.albums alter column user_id set not null';
    raise notice 'albums.user_id ahora es NOT NULL.';
  else
    raise notice 'Quedan % álbumes sin dueño; NOT NULL no se aplicó.', v_pending;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4) Comprobaciones (opcional, ejecútalas por separado)
-- ---------------------------------------------------------------------------
-- a) Cada álbum debe tener dueño y ser tuyo:
--      select id, title, user_id, updated_at from public.albums order by updated_at desc;
--
-- b) Políticas activas (no debe aparecer ninguna *_legacy_* ni *_public_* de
--    escritura sobre storage.objects):
--      select tablename, policyname, cmd, roles from pg_policies
--      where schemaname = 'public' or tablename = 'objects'
--      order by tablename, policyname;
