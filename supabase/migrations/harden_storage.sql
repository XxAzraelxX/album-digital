-- ============================================================================
-- Fase 7 · Refuerzo de Storage (defensa en profundidad)
-- ----------------------------------------------------------------------------
-- La validación de archivos del cliente (src/fileValidation.ts) comprueba
-- extensión, tipo MIME declarado, tamaño, firma binaria (magic bytes) y
-- decodificación real. Ese control protege la interfaz, pero puede eludirse
-- llamando directamente a la API de Storage con la sesión del propio usuario.
--
-- Por eso se replica la parte que el servidor puede comprobar de forma fiable:
--   * allowed_mime_types: lista blanca de tipos MIME por bucket.
--   * file_size_limit:    tamaño máximo por objeto.
--
-- Notas:
--   - Solo afecta a subidas/actualizaciones nuevas. Los archivos ya guardados
--     siguen siendo accesibles por su URL pública.
--   - El bucket "album-media" es mixto (imágenes y audio), así que su lista
--     blanca incluye ambos grupos.
--   - No se incluye image/gif porque la lista blanca autorizada del cliente lo
--     excluye (solo JPG/JPEG/PNG/WEBP).
--
-- Requisitos: multiuser_auth.sql (crea los buckets).
-- Ejecútalo en Supabase Studio → SQL Editor (o `supabase db push`).
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Medios de álbumes (imágenes + audio)
-- ---------------------------------------------------------------------------
update storage.buckets
set
  allowed_mime_types = array[
    'image/jpeg', 'image/png', 'image/webp',
    'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/mp4',
    'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav',
    'audio/wave', 'audio/vnd.wave'
  ],
  file_size_limit = 26214400  -- 25 MB, igual que el máximo del cliente
where id = 'album-media';

-- ---------------------------------------------------------------------------
-- 2) Avatares (solo imágenes)
-- ---------------------------------------------------------------------------
update storage.buckets
set
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'],
  file_size_limit = 26214400  -- 25 MB (el cliente reescala antes de subir)
where id = 'avatars';

-- ---------------------------------------------------------------------------
-- 3) Verificación
-- ---------------------------------------------------------------------------
do $$
declare
  v_row record;
begin
  for v_row in
    select id, allowed_mime_types, file_size_limit
    from storage.buckets
    where id in ('album-media', 'avatars')
    order by id
  loop
    raise notice 'bucket=% mimes=% size_limit=%',
      v_row.id, v_row.allowed_mime_types, v_row.file_size_limit;
  end loop;
end $$;
