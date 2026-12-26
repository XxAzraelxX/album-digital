import type { AlbumData } from './types'
import { mediaBucket, supabase, supabaseEnabled } from './supabase'
import { uploadContentType } from './fileValidation'

export type AlbumSummary = {
  id: string
  title: string
  coverImage: string
  updatedAt: string
}

/** Permiso de un enlace de compartición: solo ver o también editar. */
export type SharePermission = 'view' | 'edit'

/** Enlace de compartición existente de un álbum. */
export type AlbumShare = {
  token: string
  permission: SharePermission
  expiresAt: string | null
  revoked: boolean
  createdAt: string
}

/** Resultado de abrir un álbum por enlace (modo "compartido"). */
export type SharedAlbum = {
  albumId: string
  permission: SharePermission
  title: string
  coverImage: string
  content: AlbumData
}

/** Respuesta de canjear un enlace estando logueado. */
export type RedeemResult =
  | { ok: true; albumId: string; permission: SharePermission }
  | { ok: false; error: string }

function sanitizeSegment(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function newSlug() {
  return `al-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function extractOwnedPath(fileUrl: string) {
  if (!supabaseEnabled || !supabase || !fileUrl) return null
  const prefix = `${supabase.storage.from(mediaBucket).getPublicUrl('').data.publicUrl}`
  if (!fileUrl.startsWith(prefix)) return null
  const path = fileUrl.slice(prefix.length).replace(/^\/+/, '')
  return path || null
}

async function currentUserId() {
  if (!supabase) return null
  const { data } = await supabase.auth.getUser()
  return data.user?.id ?? null
}

// Lista los álbumes del usuario (RLS ya limita a los suyos).
export async function listAlbums(): Promise<AlbumSummary[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('albums')
    .select('id, title, cover_image, updated_at')
    .order('updated_at', { ascending: false })

  if (error) throw error
  const rows = data ?? []

  // Los álbumes anteriores a la Fase 2 no tienen título/portada en sus columnas:
  // se completan desde su contenido para que la tarjeta no salga vacía.
  const missingIds = rows.filter(row => !row.title).map(row => row.id)
  const fallback = new Map<string, Pick<AlbumData, 'title' | 'coverImage'>>()
  if (missingIds.length) {
    const { data: withContent } = await supabase
      .from('albums')
      .select('id, content')
      .in('id', missingIds)
    for (const row of withContent ?? []) {
      const content = row.content as AlbumData | null
      if (content) fallback.set(row.id, { title: content.title, coverImage: content.coverImage })
    }
  }

  return rows.map(row => ({
    id: row.id,
    title: row.title || fallback.get(row.id)?.title || 'Álbum sin título',
    coverImage: row.cover_image || fallback.get(row.id)?.coverImage || '',
    updatedAt: row.updated_at,
  }))
}

export async function createAlbum(content: AlbumData): Promise<string | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('albums')
    .insert({
      slug: newSlug(),
      content,
      title: content.title ?? '',
      cover_image: content.coverImage || null,
    })
    .select('id')
    .single()

  if (error) throw error
  return data?.id ?? null
}

/** Contenido de un álbum y, si ya existe, su instantánea CRDT (Fase 3). */
export type LoadedAlbum = {
  content: AlbumData | null
  yjsState: string | null
}

// Carga el álbum con todo lo que necesita el editor: el contenido (fuente de la
// app antigua y del panel) y la instantánea CRDT, si el álbum ya se abrió con el
// editor colaborativo.
export async function loadAlbumDoc(id: string): Promise<LoadedAlbum> {
  if (!supabase) return { content: null, yjsState: null }
  const { data, error } = await supabase
    .from('albums')
    .select('content, yjs_state')
    .eq('id', id)
    .maybeSingle()

  if (error) throw error
  return {
    content: (data?.content as AlbumData | null) ?? null,
    yjsState: (data?.yjs_state as string | null) ?? null,
  }
}

// Detecta el error de "columna yjs_state inexistente", que ocurre mientras la
// migración de la Fase 3 no se ha aplicado todavía en el proyecto.
function isMissingYjsState(error: { code?: string; message?: string }): boolean {
  if (error.code === '42703' || error.code === 'PGRST204') return true
  return error.message?.includes('yjs_state') ?? false
}

// Guarda el contenido y mantiene sincronizados los campos que usa el panel
// (title y cover_image) para no tener que leer todo el contenido al listar.
// Si se pasa `yjsState`, también se persiste la instantánea del documento CRDT
// (requiere la migración de la Fase 3: columna albums.yjs_state).
export async function saveAlbum(id: string, content: AlbumData, yjsState?: string): Promise<void> {
  if (!supabase) return
  const patch: Record<string, unknown> = {
    content,
    title: content.title ?? '',
    cover_image: content.coverImage || null,
  }
  if (yjsState !== undefined) patch.yjs_state = yjsState
  const { error } = await supabase.from('albums').update(patch).eq('id', id)
  if (!error) return

  // Si el único problema es que aún no existe la columna de la instantánea
  // CRDT, se reintenta sin ella para no perder el contenido del álbum. Así el
  // editor sigue funcionando aunque la migración se aplique más tarde.
  if (yjsState !== undefined && isMissingYjsState(error)) {
    const { error: retryError } = await supabase
      .from('albums')
      .update({ content, title: patch.title, cover_image: patch.cover_image })
      .eq('id', id)
    if (retryError) throw retryError
    return
  }

  throw error
}

export async function deleteAlbum(id: string): Promise<void> {
  if (!supabase) return
  const userId = await currentUserId()
  if (userId) await removeFolder(`${userId}/${id}`)
  const { error } = await supabase.from('albums').delete().eq('id', id)
  if (error) throw error
}

// Borra recursivamente una carpeta del bucket de medios (archivos y subcarpetas).
async function removeFolder(folder: string) {
  if (!supabase) return
  const { data, error } = await supabase.storage.from(mediaBucket).list(folder, { limit: 1000 })
  if (error || !data) return

  const files = data.filter(entry => entry.id).map(entry => `${folder}/${entry.name}`)
  const subfolders = data.filter(entry => !entry.id).map(entry => `${folder}/${entry.name}`)

  if (files.length) await supabase.storage.from(mediaBucket).remove(files)
  for (const sub of subfolders) await removeFolder(sub)
}

// Sube un archivo a {user_id}/{album_id}/{folder}/... para respetar la política
// de Storage por carpeta de usuario.
export async function uploadMediaFile(file: File, folder: 'images' | 'audio', albumId: string) {
  if (!supabase) return null
  const userId = await currentUserId()
  if (!userId) return null

  const extension = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')) : ''
  const path = [
    userId,
    sanitizeSegment(albumId) || 'album',
    folder,
    `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${sanitizeSegment(extension) || ''}`,
  ].join('/')

  const { error } = await supabase.storage.from(mediaBucket).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: uploadContentType(file),
  })

  if (error) throw error
  return supabase.storage.from(mediaBucket).getPublicUrl(path).data.publicUrl
}

export async function deleteOwnedMedia(fileUrl: string) {
  if (!supabase) return
  const path = extractOwnedPath(fileUrl)
  if (!path) return
  const { error } = await supabase.storage.from(mediaBucket).remove([path])
  if (error) throw error
}

// ---------------------------------------------------------------------------
// Compartir álbumes por enlace (Fase 6)
// ---------------------------------------------------------------------------

// Respuesta interna de las RPC de compartición (album_share_*).
type ShareRpcResponse = {
  ok: boolean
  error?: string
  token?: string
  permission?: string
  expiresAt?: string | null
  albumId?: string
  title?: string
  coverImage?: string
  content?: AlbumData | null
}

function asPermission(value: string | undefined): SharePermission {
  return value === 'edit' ? 'edit' : 'view'
}

// Crea un enlace de compartición. El token lo genera el servidor; solo el dueño
// del álbum puede crearlo.
export async function createShareLink(
  albumId: string,
  permission: SharePermission,
  expiresAt: string | null = null,
): Promise<AlbumShare> {
  if (!supabase) throw new Error('Supabase no está configurado.')
  const { data, error } = await supabase.rpc('album_share_create', {
    p_album_id: albumId,
    p_permission: permission,
    p_expires_at: expiresAt,
  })
  if (error) throw error

  const result = data as ShareRpcResponse | null
  if (!result?.ok || !result.token) throw new Error(result?.error ?? 'No se pudo crear el enlace.')
  return {
    token: result.token,
    permission: asPermission(result.permission),
    expiresAt: result.expiresAt ?? null,
    revoked: false,
    createdAt: new Date().toISOString(),
  }
}

// Lista los enlaces activos y revocados de un álbum (solo el dueño los ve).
export async function listShares(albumId: string): Promise<AlbumShare[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('album_shares')
    .select('token, permission, expires_at, revoked, created_at')
    .eq('album_id', albumId)
    .order('created_at', { ascending: false })
  if (error) throw error

  return (data ?? []).map(row => ({
    token: row.token,
    permission: asPermission(row.permission),
    expiresAt: row.expires_at,
    revoked: row.revoked,
    createdAt: row.created_at,
  }))
}

// Revoca un enlace (deja de funcionar, pero se conserva el registro).
export async function revokeShare(token: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase.from('album_shares').update({ revoked: true }).eq('token', token)
  if (error) throw error
}

// Lee un álbum a partir de su token de enlace. No requiere sesión: es la vía
// del enlace de "solo ver". Devuelve null si el enlace no existe, caducó o se
// revocó.
export async function readSharedAlbum(token: string): Promise<SharedAlbum | null> {
  if (!supabase) return null
  const { data, error } = await supabase.rpc('album_share_read', { p_token: token })
  if (error) throw error

  const result = data as ShareRpcResponse | null
  if (!result?.ok || !result.albumId || !result.content) return null
  return {
    albumId: result.albumId,
    permission: asPermission(result.permission),
    title: result.title ?? '',
    coverImage: result.coverImage ?? '',
    content: result.content,
  }
}

// Canjea un enlace estando logueado. Si el permiso es 'edit', el usuario queda
// como colaborador y ya puede guardar cambios y subir medios.
export async function redeemShare(token: string): Promise<RedeemResult> {
  if (!supabase) return { ok: false, error: 'disabled' }
  const { data, error } = await supabase.rpc('album_share_redeem', { p_token: token })
  if (error) throw error

  const result = data as ShareRpcResponse | null
  if (!result?.ok || !result.albumId) return { ok: false, error: result?.error ?? 'not_found' }
  return { ok: true, albumId: result.albumId, permission: asPermission(result.permission) }
}
