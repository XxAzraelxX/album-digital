-- ============================================================================
-- Fase 3 · Sincronización en tiempo real por álbum (Yjs + Supabase Realtime)
-- ----------------------------------------------------------------------------
-- Este script es ADITIVO: no toca tablas, columnas ni políticas existentes, así
-- que la versión ya publicada sigue funcionando igual. Añade:
--
--   1. albums.yjs_state: instantánea CRDT (Yjs) en base64, nullable. La app
--      antigua/el panel siguen leyendo y escribiendo `content` (JSONB); esta
--      columna solo la usa el editor colaborativo.
--   2. Un canal privado por álbum, de nombre `album:<album_id>`, autorizado
--      mediante RLS sobre `realtime.messages` y reutilizando las funciones de
--      permisos owns_album() / is_album_collaborator() de album_sharing.sql.
--
-- Requisitos: init_album_cloud.sql, multiuser_auth.sql, finalize_multiuser.sql
-- y album_sharing.sql (de donde se reutilizan las funciones de permisos).
--
-- Ejecútalo en Supabase Studio → SQL Editor.
--
-- IMPORTANTE (Realtime settings): para que un canal marcado como privado
-- (`config.private = true`) exija estas políticas, desactiva en el panel
-- Supabase → Project Settings → Realtime → *Allow public access*.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Columna para la instantánea CRDT
-- ---------------------------------------------------------------------------
-- text en base64 (Yjs produce binario; se transporta como texto por PostgREST).
-- Nullable a propósito: los álbumes antiguos no tienen estado y se inicializan
-- a partir de `content` la primera vez que se abre el editor colaborativo.
alter table public.albums add column if not exists yjs_state text;

-- ---------------------------------------------------------------------------
-- 2) Funciones auxiliares para autorizar el canal
-- ---------------------------------------------------------------------------

-- Extrae el album_id del nombre de canal "album:<uuid>" de forma segura:
-- devuelve null si el topic no sigue ese formato (así cualquier otro canal no
-- autoriza por accidente).
create or replace function public.realtime_album_id(p_topic text)
returns uuid
language sql
immutable
as $$
  select case
    when p_topic ~* '^album:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substring(p_topic from 7)::uuid
    else null
  end;
$$;

-- ¿El usuario actual puede entrar al canal del álbum? Reutiliza las funciones
-- SECURITY DEFINER ya existentes (evitan recursión y saltan el RLS interno).
-- Solo autenticados: los enlaces "solo ver" sin cuenta no sincronizan (no editan).
create or replace function public.can_access_album_channel(p_album_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select p_album_id is not null
    and (
      public.owns_album(p_album_id)
      or public.is_album_collaborator(p_album_id, auth.uid())
    );
$$;

-- ---------------------------------------------------------------------------
-- 3) RLS sobre realtime.messages (canales privados)
-- ---------------------------------------------------------------------------
-- NOTA: RLS ya está activado en realtime.messages y NO debe re-activarse
-- (un ALTER TABLE ... ENABLE ROW LEVEL SECURITY falla con "must be owner of
-- table messages" y aborta la migración). Solo se crean políticas.
--
--   select = recibir     (broadcast entrante y estado de presencia)
--   insert = enviar      (broadcast saliente y publicación de presencia)

drop policy if exists album_channel_read on realtime.messages;
create policy album_channel_read
on realtime.messages
for select
to authenticated
using (
  realtime.messages.extension in ('broadcast', 'presence')
  and public.can_access_album_channel(public.realtime_album_id(realtime.topic()))
);

drop policy if exists album_channel_write on realtime.messages;
create policy album_channel_write
on realtime.messages
for insert
to authenticated
with check (
  realtime.messages.extension in ('broadcast', 'presence')
  and public.can_access_album_channel(public.realtime_album_id(realtime.topic()))
);

-- ---------------------------------------------------------------------------
-- 4) Permisos
-- ---------------------------------------------------------------------------
-- Los helpers se usan dentro de las políticas; solo el rol logueado los necesita.
revoke execute on function public.realtime_album_id(text) from public, anon;
grant execute on function public.realtime_album_id(text) to authenticated;

revoke execute on function public.can_access_album_channel(uuid) from public, anon;
grant execute on function public.can_access_album_channel(uuid) to authenticated;

-- `authenticated` ya tiene SELECT/UPDATE sobre public.albums (init_album_cloud.sql),
-- así que puede escribir yjs_state sin grants adicionales.

-- ---------------------------------------------------------------------------
-- 5) Comprobaciones (opcional, ejecútalas por separado)
-- ---------------------------------------------------------------------------
-- a) La columna existe:
--      select column_name, data_type, is_nullable
--      from information_schema.columns
--      where table_schema = 'public' and table_name = 'albums'
--        and column_name = 'yjs_state';
--
-- b) Políticas del canal:
--      select policyname, cmd, roles, qual, with_check
--      from pg_policies
--      where schemaname = 'realtime' and tablename = 'messages';
--
-- c) Prueba rápida del parser de topic:
--      select public.realtime_album_id('album:00000000-0000-0000-0000-000000000000') as ok,
--             public.realtime_album_id('otro:123') as debe_ser_null;
