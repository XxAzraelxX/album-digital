-- ============================================================================
-- Fase 9 · Bucket de medios privado + URLs firmadas
-- ----------------------------------------------------------------------------
-- Problema: con el bucket "album-media" en público, quien conozca la URL de una
-- foto la abre sin iniciar sesión, aunque el álbum sea privado. Revocar el
-- enlace de compartición no revoca esas URLs.
--
-- Solución: el bucket pasa a PRIVADO. Desde ahí, un objeto solo se sirve con
-- una URL FIRMADA y temporal:
--   * Dueño y colaboradores la piden al vuelo con la sesión (RLS sobre
--     storage.objects); ver src/signedMedia.ts.
--   * El visitante anónimo de un enlace la obtiene a través de la Edge Function
--     "share-media", que valida el token y que cada ruta pertenece al álbum.
--
-- El valor guardado en el álbum (photos.src/thumb, music.src, coverImage) sigue
-- siendo la URL pública del objeto: se usa como "portador de ruta". Al pintar,
-- el cliente extrae su ruta y la cambia por una URL firmada, así que NO hay que
-- migrar el contenido existente.
--
-- Notas:
--   * Las políticas de escritura por carpeta de usuario y la de colaboradores
--     (album_sharing.sql) no cambian; aportan el SELECT que RLS necesita para
--     firmar (createSignedUrls) y para list() al borrar un álbum.
--   * El bucket "avatars" se deja PÚBLICO a propósito: los avatares de los
--     colaboradores se comparten por presencia (canal Realtime) y no habría
--     forma de firmar el avatar de otro usuario sin abrir su carpeta.
--
-- Requisitos: multiuser_auth.sql y album_sharing.sql.
-- Ejecútalo en Supabase Studio → SQL Editor (o `supabase db push`).
--
-- COMPROBACIÓN PREVIA (recomendada): al pasar el bucket a privado, un objeto
-- solo se puede firmar si su ruta empieza por "{user_id}/...". Los medios de la
-- etapa antigua que sigan en "album-principal/..." ya no se podrían firmar.
-- Ejecuta esto y confirma que la primera carpeta es un uuid de usuario:
--
--   select (storage.foldername(name))[1] as carpeta, count(*) as objetos
--   from storage.objects
--   where bucket_id = 'album-media'
--   group by 1
--   order by objetos desc;
-- ============================================================================

-- 1) El bucket de medios deja de ser público: sin URL firmada, no se sirve.
update storage.buckets
set public = false
where id = 'album-media';

-- 2) El dueño conserva SELECT sobre sus objetos ("{user_id}/{album_id}/...").
--    Es lo que permite firmar sus propias rutas y listarlas al borrar un álbum.
--    (Si ya se aplicó storage_read_hardening.sql, esto es idempotente.)
drop policy if exists album_media_public_read on storage.objects;

drop policy if exists album_media_owner_select on storage.objects;
create policy album_media_owner_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'album-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 3) Verificación informativa.
do $$
declare
  v_public boolean;
  v_row record;
begin
  select public into v_public from storage.buckets where id = 'album-media';
  raise notice 'bucket=album-media public=%', v_public;

  for v_row in
    select policyname, cmd, roles
    from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname like 'album_media_%'
    order by policyname
  loop
    raise notice 'policy=% cmd=% roles=%', v_row.policyname, v_row.cmd, v_row.roles;
  end loop;
end $$;
