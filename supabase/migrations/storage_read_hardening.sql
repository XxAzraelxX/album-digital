-- ============================================================================
-- Fase 8 · Privacidad de lectura en Storage (anti-enumeración)
-- ----------------------------------------------------------------------------
-- Problema: la política "album_media_public_read" (for select to public) deja
-- que cualquiera, sin sesión, LISTE los objetos de "album-media" y "avatars"
-- con la API de Storage. Como son buckets públicos, basta ese listado para
-- descubrir las rutas ({user_id}/{album_id}/...) y abrir después cualquier foto
-- o audio por su URL pública.
--
-- Solución mínima: se retira esa política amplia. En un bucket público la
-- descarga por URL pública (/storage/v1/object/public/...) NO pasa por RLS
-- (la sirve el endpoint público), así que las imágenes siguen cargando igual;
-- lo único que deja de estar permitido es el listado/enumeración.
--
-- Para no romper la app se añade SELECT para el dueño: al borrar un álbum se
-- usa storage.list() para vaciar su carpeta (src/cloudAlbum.ts → removeFolder)
-- y list() sí pasa por RLS. Los colaboradores ya tienen lectura por la
-- política "album_media_collaborator_all" (album_sharing.sql).
--
-- Requisitos: multiuser_auth.sql y album_sharing.sql.
-- Ejecútalo en Supabase Studio → SQL Editor (o `supabase db push`).
-- ============================================================================

-- 1) Retirar la lectura amplia que permitía enumerar los archivos.
drop policy if exists album_media_public_read on storage.objects;

-- 2) El dueño conserva SELECT sobre sus propios objetos (ruta
--    "{user_id}/{album_id}/..."), necesario para list() al borrar un álbum.
drop policy if exists album_media_owner_select on storage.objects;
create policy album_media_owner_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'album-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) Verificación informativa de las políticas resultantes.
do $$
declare
  v_row record;
begin
  for v_row in
    select policyname, cmd, roles
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname in ('album_media_public_read', 'album_media_owner_select')
    order by policyname
  loop
    raise notice 'policy=% cmd=% roles=%', v_row.policyname, v_row.cmd, v_row.roles;
  end loop;
end $$;
