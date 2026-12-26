// ============================================================================
// Edge Function · share-media
// ----------------------------------------------------------------------------
// El bucket "album-media" es privado: una foto o un audio solo se sirven con
// una URL firmada (temporal). El dueño y los colaboradores pueden firmar sus
// propias rutas desde el navegador (RLS sobre storage.objects). Un visitante
// anónimo que abre un álbum por enlace NO tiene sesión ni permisos, así que
// necesita esta función como intermediario:
//
//   1. Recibe el token de compartición y la lista de rutas solicitadas.
//   2. Comprueba que el token existe, no está revocado ni caducado.
//   3. Comprueba que cada ruta pertenece al álbum autorizado
//      ("{owner_id}/{album_id}/..."). Cualquier ruta ajena se descarta.
//   4. Firma las rutas válidas con la clave de servicio y devuelve las URLs.
//
// Solo se devuelve JSON con URLs cortas: los bytes del archivo no pasan por la
// función (los sirve Storage), así que el consumo es mínimo.
//
// Despliegue (con la CLI de Supabase):
//   supabase functions deploy share-media
// Las variables SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY las inyecta Supabase
// automáticamente en el entorno de ejecución (no hay que definirlas a mano).
// ============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2'

// Bucket de medios (mismo valor que VITE_SUPABASE_MEDIA_BUCKET en el cliente).
const MEDIA_BUCKET = Deno.env.get('MEDIA_BUCKET') ?? 'album-media'
// Caducidad por defecto y máxima de las URLs firmadas, en segundos.
const DEFAULT_TTL = 3600
const MAX_TTL = 3600
// Límite defensivo del número de rutas por petición.
const MAX_PATHS = 200

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

// Supabase inyecta la clave privilegiada en el entorno de la función. En los
// proyectos nuevos convive la vieja clave `service_role` (un JWT) con las claves
// nuevas (`sb_secret_…`), así que se aceptan varios nombres y se usa la que
// realmente tenga permisos (la antigua puede haber quedado sin verificar).
const SERVICE_KEY_NAMES = ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY', 'SERVICE_ROLE_KEY']

type Admin = ReturnType<typeof createClient>
type Privileged = { client: Admin | null; hint: string }

let cachedPrivileged: Privileged | null = null

// Rol con el que actúa una clave. Solo se usa para los diagnósticos de error:
// nunca se devuelve ni se registra el valor de la clave.
function keyRole(key: string): string {
  if (key.startsWith('sb_secret_')) return 'service_role (clave nueva)'
  if (key.startsWith('sb_publishable_')) return 'anon (clave nueva)'
  const parts = key.split('.')
  if (parts.length !== 3) return 'formato desconocido'
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }
    return payload.role ?? 'sin claim role'
  } catch {
    return 'jwt ilegible'
  }
}

// Se queda con el primer cliente que de verdad pueda leer la tabla de enlaces.
async function privilegedClient(url: string): Promise<Privileged> {
  if (cachedPrivileged?.client) return cachedPrivileged

  const keys = SERVICE_KEY_NAMES
    .map(name => ({ name, value: Deno.env.get(name)?.trim() ?? '' }))
    .filter(entry => entry.value !== '')

  let hint = 'no hay ninguna clave de servicio en el entorno de la función'
  for (const { name, value } of keys) {
    const client = createClient(url, value, { auth: { persistSession: false, autoRefreshToken: false } })
    const { error } = await client.from('album_shares').select('token').limit(1)
    if (!error) {
      cachedPrivileged = { client, hint: '' }
      return cachedPrivileged
    }
    hint = `${name} actúa como ${keyRole(value)}, pero la consulta falló: ${error.message}`
  }

  return { client: null, hint: `${hint} (claves presentes: ${keys.map(entry => entry.name).join(', ') || 'ninguna'})` }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405)

  try {
    return await handle(req)
  } catch (error) {
    // Cualquier fallo no previsto se devuelve con su mensaje: así nunca queda un
    // 500 opaco y se puede ver la causa en la respuesta y en los logs.
    return json({
      ok: false,
      error: 'unexpected',
      message: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    }, 500)
  }
})

async function handle(req: Request): Promise<Response> {
  let payload: { token?: unknown; paths?: unknown; expiresIn?: unknown }
  try {
    payload = await req.json()
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400)
  }

  const token = typeof payload.token === 'string' ? payload.token.trim() : ''
  const paths = Array.isArray(payload.paths)
    ? payload.paths.filter((path): path is string => typeof path === 'string' && path.length > 0)
    : []
  const requestedTtl = typeof payload.expiresIn === 'number' ? payload.expiresIn : DEFAULT_TTL
  const expiresIn = Math.min(Math.max(Math.trunc(requestedTtl), 60), MAX_TTL)

  if (!token || paths.length === 0) return json({ ok: false, error: 'bad_request' }, 400)
  if (paths.length > MAX_PATHS) return json({ ok: false, error: 'too_many_paths' }, 400)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  if (!supabaseUrl) {
    return json({
      ok: false,
      error: 'misconfigured',
      message: 'Falta SUPABASE_URL en el entorno de la función.',
    }, 500)
  }

  // Se resuelve sola una clave con permisos sobre las tablas de compartición. Si
  // ninguna sirve (p. ej. la clave de servicio quedó sin verificar), se devuelve
  // el motivo exacto en vez de un "permission denied" opaco.
  const { client: admin, hint } = await privilegedClient(supabaseUrl)
  if (!admin) {
    return json({ ok: false, error: 'misconfigured', message: hint }, 500)
  }

  // 1) El token debe existir y seguir vigente.
  const { data: share, error: shareError } = await admin
    .from('album_shares')
    .select('album_id, revoked, expires_at')
    .eq('token', token)
    .maybeSingle()

  if (shareError) return json({ ok: false, error: 'lookup_failed', message: shareError.message }, 500)
  if (!share || share.revoked) return json({ ok: false, error: 'not_found' }, 404)
  if (share.expires_at && Date.parse(share.expires_at) <= Date.now()) {
    return json({ ok: false, error: 'expired' }, 410)
  }

  // 2) Dueño del álbum: define el prefijo de las rutas autorizadas.
  const { data: album, error: albumError } = await admin
    .from('albums')
    .select('user_id')
    .eq('id', share.album_id)
    .maybeSingle()

  if (albumError) return json({ ok: false, error: 'lookup_failed', message: albumError.message }, 500)
  if (!album?.user_id) return json({ ok: false, error: 'not_found' }, 404)

  // 3) Solo se firman rutas dentro de la carpeta del álbum autorizado.
  const prefix = `${album.user_id}/${share.album_id}/`
  const allowed = paths.filter(path => path.startsWith(prefix) && !path.includes('..'))
  if (allowed.length === 0) return json({ ok: true, urls: {}, expiresIn })

  // 4) Firma con la clave de servicio (salta RLS, ya validamos la pertenencia).
  const { data: signed, error: signError } = await admin.storage
    .from(MEDIA_BUCKET)
    .createSignedUrls(allowed, expiresIn)

  if (signError) return json({ ok: false, error: 'sign_failed', message: signError.message }, 500)
  if (!signed) return json({ ok: false, error: 'sign_failed', message: 'Storage no devolvió resultados.' }, 500)

  const urls: Record<string, string> = {}
  const failed: string[] = []
  for (const item of signed) {
    if (item.path && item.signedUrl) urls[item.path] = item.signedUrl
    else failed.push(item.error ?? item.path ?? 'desconocido')
  }
  // Si ninguna ruta se pudo firmar, el motivo de Storage es la causa del fallo.
  if (Object.keys(urls).length === 0 && failed.length > 0) {
    return json({ ok: false, error: 'sign_failed', message: failed.join('; ') }, 500)
  }

  return json({ ok: true, urls, expiresIn })
}
