-- ============================================================================
-- Fase 6 · Compartir álbumes mediante enlaces (ver / editar)
-- ----------------------------------------------------------------------------
-- Añade:
--   1. album_shares: enlaces con token y permiso ('view' o 'edit').
--   2. album_collaborators: usuarios que canjearon un enlace de edición.
--   3. Políticas RLS para que un colaborador-editor pueda leer y editar el
--      álbum (y subir medios a su carpeta) SIN abrir la tabla al rol `anon`.
--   4. Funciones SECURITY DEFINER: único camino de `anon` (leer con token) y
--      canje del token por parte de un usuario logueado.
--
-- Requisitos: init_album_cloud.sql, multiuser_auth.sql y finalize_multiuser.sql.
--
-- Ejecútalo en Supabase Studio → SQL Editor (o `supabase db push`).
-- ============================================================================

-- pgcrypto ya se crea en init_album_cloud.sql; se repite por seguridad
-- (se usa gen_random_bytes para el token).
-- NOTA: en Supabase pgcrypto suele instalarse en el esquema `extensions`, por
-- eso las funciones que lo usan añaden ese esquema a su search_path.
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) Tablas
-- ---------------------------------------------------------------------------
create table if not exists public.album_shares (
  token       text primary key,
  album_id    uuid not null references public.albums(id) on delete cascade,
  permission  text not null check (permission in ('view', 'edit')),
  created_by  uuid not null references auth.users(id) on delete cascade,
  expires_at  timestamptz,
  revoked     boolean not null default false,
  created_at  timestamptz not null default timezone('utc', now())
);

create index if not exists album_shares_album_id_idx on public.album_shares (album_id);

create table if not exists public.album_collaborators (
  album_id   uuid not null references public.albums(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'editor' check (role in ('editor')),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (album_id, user_id)
);

create index if not exists album_collaborators_user_id_idx on public.album_collaborators (user_id);

-- ---------------------------------------------------------------------------
-- 2) Funciones auxiliares (SECURITY DEFINER)
--    Se usan dentro de las políticas RLS y evitan la recursión infinita
--    (albums → album_collaborators → albums), porque saltan el RLS interno.
-- ---------------------------------------------------------------------------

-- ¿El usuario actual es dueño del álbum?
create or replace function public.owns_album(p_album_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.albums
    where id = p_album_id and user_id = auth.uid()
  );
$$;

-- ¿p_user_id colabora en el álbum?
create or replace function public.is_album_collaborator(p_album_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.album_collaborators
    where album_id = p_album_id and user_id = p_user_id
  );
$$;

-- Extrae el album_id de una ruta de Storage "{user_id}/{album_id}/..." de
-- forma segura: devuelve null si el segundo segmento no es un uuid (así la
-- ruta heredada "album-principal/..." no rompe el cast).
create or replace function public.storage_album_id(p_name text)
returns uuid
language sql
immutable
as $$
  select case
    when (storage.foldername(p_name))[2]
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then ((storage.foldername(p_name))[2])::uuid
    else null
  end;
$$;

-- ---------------------------------------------------------------------------
-- 3) RLS: album_shares (solo el dueño del álbum)
--    La inserción la hace album_share_create (SECURITY DEFINER), por eso no
--    se define política de INSERT para los roles del frontend.
-- ---------------------------------------------------------------------------
alter table public.album_shares enable row level security;

drop policy if exists album_shares_owner_select on public.album_shares;
create policy album_shares_owner_select on public.album_shares
  for select to authenticated
  using (public.owns_album(album_id));

drop policy if exists album_shares_owner_update on public.album_shares;
create policy album_shares_owner_update on public.album_shares
  for update to authenticated
  using (public.owns_album(album_id))
  with check (public.owns_album(album_id));

drop policy if exists album_shares_owner_delete on public.album_shares;
create policy album_shares_owner_delete on public.album_shares
  for delete to authenticated
  using (public.owns_album(album_id));

-- ---------------------------------------------------------------------------
-- 4) RLS: album_collaborators
-- ---------------------------------------------------------------------------
alter table public.album_collaborators enable row level security;

drop policy if exists album_collaborators_select on public.album_collaborators;
create policy album_collaborators_select on public.album_collaborators
  for select to authenticated
  using (user_id = auth.uid() or public.owns_album(album_id));

drop policy if exists album_collaborators_owner_delete on public.album_collaborators;
create policy album_collaborators_owner_delete on public.album_collaborators
  for delete to authenticated
  using (public.owns_album(album_id));

-- ---------------------------------------------------------------------------
-- 5) RLS: albums → el colaborador puede leer y editar
-- ---------------------------------------------------------------------------
drop policy if exists albums_collaborator_select on public.albums;
create policy albums_collaborator_select on public.albums
  for select to authenticated
  using (public.is_album_collaborator(id, auth.uid()));

drop policy if exists albums_collaborator_update on public.albums;
create policy albums_collaborator_update on public.albums
  for update to authenticated
  using (public.is_album_collaborator(id, auth.uid()))
  with check (public.is_album_collaborator(id, auth.uid()));

-- Protege la propiedad: un editor NO puede reasignarse el álbum ni cambiar el id.
create or replace function public.albums_protect_owner()
returns trigger
language plpgsql
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'No está permitido cambiar el propietario del álbum.';
  end if;
  if new.id is distinct from old.id then
    raise exception 'No está permitido cambiar el id del álbum.';
  end if;
  return new;
end;
$$;

drop trigger if exists albums_protect_owner on public.albums;
create trigger albums_protect_owner
before update on public.albums
for each row execute function public.albums_protect_owner();

-- ---------------------------------------------------------------------------
-- 6) RLS: Storage → el editor puede subir/borrar en la carpeta del álbum
--    (ruta "{owner_id}/{album_id}/..."). El cast a uuid va dentro de
--    storage_album_id, así que no falla con rutas no válidas.
-- ---------------------------------------------------------------------------
drop policy if exists album_media_collaborator_all on storage.objects;
create policy album_media_collaborator_all on storage.objects
  for all to authenticated
  using (
    bucket_id = 'album-media'
    and public.is_album_collaborator(public.storage_album_id(name), auth.uid())
  )
  with check (
    bucket_id = 'album-media'
    and public.is_album_collaborator(public.storage_album_id(name), auth.uid())
  );

-- ---------------------------------------------------------------------------
-- 7) Funciones públicas (RPC)
-- ---------------------------------------------------------------------------

-- Lee un álbum a partir de su token. NO requiere sesión (rol anon):
-- es la vía del enlace de "solo ver".
create or replace function public.album_share_read(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.album_shares%rowtype;
  v_album public.albums%rowtype;
begin
  select * into v_share
  from public.album_shares
  where token = p_token
    and revoked = false
    and (expires_at is null or expires_at > timezone('utc', now()));

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into v_album from public.albums where id = v_share.album_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'albumId', v_album.id,
    'permission', v_share.permission,
    'title', v_album.title,
    'coverImage', v_album.cover_image,
    'content', v_album.content
  );
end;
$$;

-- Canjea un token estando logueado. Si el permiso es 'edit', añade al usuario
-- como colaborador: desde ahí ya puede guardar cambios y subir medios (RLS).
create or replace function public.album_share_redeem(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_share public.album_shares%rowtype;
begin
  select * into v_share
  from public.album_shares
  where token = p_token
    and revoked = false
    and (expires_at is null or expires_at > timezone('utc', now()));

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if v_share.permission = 'edit' then
    if v_uid is null then
      return jsonb_build_object('ok', false, 'error', 'auth_required');
    end if;
    insert into public.album_collaborators (album_id, user_id, role)
    values (v_share.album_id, v_uid, 'editor')
    on conflict (album_id, user_id) do nothing;
  end if;

  return jsonb_build_object(
    'ok', true,
    'albumId', v_share.album_id,
    'permission', v_share.permission
  );
end;
$$;

-- Crea un enlace de compartición. Solo el dueño del álbum; el token se genera
-- en el servidor (no se confía en el cliente).
create or replace function public.album_share_create(
  p_album_id uuid,
  p_permission text,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'auth_required');
  end if;

  if p_permission not in ('view', 'edit') then
    return jsonb_build_object('ok', false, 'error', 'invalid_permission');
  end if;

  if not exists (select 1 from public.albums where id = p_album_id and user_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;

  v_token := encode(gen_random_bytes(24), 'hex');

  insert into public.album_shares (token, album_id, permission, created_by, expires_at)
  values (v_token, p_album_id, p_permission, v_uid, p_expires_at);

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'permission', p_permission,
    'expiresAt', p_expires_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8) Permisos
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

-- Tablas: solo usuarios logueados; las políticas restringen al dueño.
grant select, update, delete on public.album_shares to authenticated;
grant select on public.album_collaborators to authenticated;
revoke all on public.album_shares from anon;
revoke all on public.album_collaborators from anon;

-- RPC de lectura: accesible a anon (enlace "ver" sin cuenta).
revoke execute on function public.album_share_read(text) from public;
grant execute on function public.album_share_read(text) to anon, authenticated;

-- RPC de canje y creación: solo usuarios logueados.
revoke execute on function public.album_share_redeem(text) from public, anon;
grant execute on function public.album_share_redeem(text) to authenticated;

revoke execute on function public.album_share_create(uuid, text, timestamptz) from public, anon;
grant execute on function public.album_share_create(uuid, text, timestamptz) to authenticated;

-- Auxiliares usadas dentro de las políticas (solo rol logueado).
revoke execute on function public.owns_album(uuid) from public, anon;
grant execute on function public.owns_album(uuid) to authenticated;

revoke execute on function public.is_album_collaborator(uuid, uuid) from public, anon;
grant execute on function public.is_album_collaborator(uuid, uuid) to authenticated;

revoke execute on function public.storage_album_id(text) from public, anon;
grant execute on function public.storage_album_id(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 9) Comprobaciones (opcional, ejecútalas por separado)
-- ---------------------------------------------------------------------------
-- a) Enlaces y colaboradores:
--      select token, album_id, permission, revoked, expires_at, created_at
--      from public.album_shares order by created_at desc;
--      select * from public.album_collaborators;
--
-- b) Políticas activas:
--      select tablename, policyname, cmd, roles from pg_policies
--      where schemaname = 'public' or tablename = 'objects'
--      order by tablename, policyname;
--
-- NOTA: la política albums_collaborator_select hace que los álbumes
-- compartidos también aparezcan al listar (listAlbums). Si no se quieren ver
-- en "Mis álbumes", filtra por user_id en el frontend o muéstralos en una
-- sección "Compartidos conmigo".
