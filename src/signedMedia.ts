import { useCallback, useEffect, useMemo, useState } from 'react'
import { mediaBucket, supabase, supabaseEnabled } from './supabase'

// Bucket privado + URLs firmadas.
// ---------------------------------------------------------------------------
// Lo que se guarda en el álbum (photos.src/thumb, music.src, coverImage) es la
// URL pública del objeto en Storage; se usa como "portador de ruta". Al pintar,
// aquí se extrae su ruta y se cambia por una URL firmada temporal:
//   * Con sesión (dueño o colaborador) se firma en el propio navegador: la RLS
//     de storage.objects ya limita el acceso a sus rutas.
//   * Sin sesión (visitante de un enlace "solo ver") se pide a la Edge Function
//     "share-media", que valida el token y la pertenencia de cada ruta.
// Las firmas caducan: se renuevan unos minutos antes de expirar para que una
// sesión larga (una boda, por ejemplo) no se quede sin fotos.
//
// Las firmas vigentes se guardan en sessionStorage. Reutilizar la MISMA URL
// firmada al recargar permite que el navegador sirva la imagen desde su caché
// HTTP; con una firma nueva (URL distinta en cada carga) siempre se descarga.

const SIGNED_TTL_SECONDS = 3600
const REFRESH_MARGIN_MS = 5 * 60 * 1000
const RETRY_MS = 30 * 1000
const CACHE_PREFIX = 'album-media-signed-v1'

type CacheEntry = { url: string; expiresAt: number }
type Cache = Record<string, CacheEntry>

function readCache(): Cache {
  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}:${mediaBucket}`)
    return raw ? (JSON.parse(raw) as Cache) : {}
  } catch {
    return {}
  }
}

function writeCache(cache: Cache) {
  try {
    sessionStorage.setItem(`${CACHE_PREFIX}:${mediaBucket}`, JSON.stringify(cache))
  } catch {
    // Modo privado o cuota llena: la caché es solo una optimización.
  }
}

// Descarta las firmas ya caducadas para que la caché no crezca sin control.
function pruneCache(cache: Cache) {
  const now = Date.now()
  for (const path of Object.keys(cache)) {
    if (cache[path].expiresAt <= now) delete cache[path]
  }
}

// Prefijo de las URLs del bucket. Aunque el bucket sea privado, getPublicUrl()
// construye la misma cadena; sirve para reconocer las rutas propias.
function bucketPrefix() {
  if (!supabase) return ''
  return supabase.storage.from(mediaBucket).getPublicUrl('').data.publicUrl.replace(/\/+$/, '')
}

// Devuelve la ruta dentro del bucket si el valor apunta a él; null para URLs
// externas, data:/blob: o el prefijo local de audio ("audio:").
export function storagePathOf(value: string | null | undefined): string | null {
  const raw = value?.trim()
  if (!raw || !supabaseEnabled || !supabase) return null
  if (raw.startsWith('data:') || raw.startsWith('blob:') || raw.startsWith('audio:')) return null
  const base = bucketPrefix()
  if (!base || !raw.startsWith(`${base}/`)) return null
  const path = raw.slice(base.length + 1).split('?')[0]
  return path || null
}

async function signWithSession(paths: string[]): Promise<Record<string, string>> {
  if (!supabase) return {}
  const { data, error } = await supabase.storage
    .from(mediaBucket)
    .createSignedUrls(paths, SIGNED_TTL_SECONDS)
  if (error) throw error
  const urls: Record<string, string> = {}
  for (const item of data ?? []) {
    if (item.path && item.signedUrl) urls[item.path] = item.signedUrl
  }
  return urls
}

async function signWithShareToken(token: string, paths: string[]): Promise<Record<string, string>> {
  if (!supabase) return {}
  const { data, error } = await supabase.functions.invoke('share-media', {
    body: { token, paths, expiresIn: SIGNED_TTL_SECONDS },
  })
  if (error) {
    // Cuando la función falla (500), el cuerpo trae el detalle; se incluye para
    // que el error sea legible en la consola y en la pestaña Network.
    const context = (error as { context?: Response }).context
    let detail = ''
    if (context) {
      const raw = await context.clone().text().catch(() => '')
      if (raw) {
        try {
          const body = JSON.parse(raw) as { error?: string; message?: string; code?: string; msg?: string }
          detail = [body.error ?? body.code, body.message ?? body.msg].filter(Boolean).join(' — ')
        } catch {
          // Respuesta en texto plano (p. ej. un error de arranque de la función).
          detail = raw.slice(0, 300)
        }
      }
    }
    throw new Error(`share-media: ${detail || `respuesta ${context?.status ?? 500}`}`)
  }
  const result = data as { ok?: boolean; urls?: Record<string, string>; error?: string; message?: string } | null
  if (!result?.ok) {
    const detail = [result?.error, result?.message].filter(Boolean).join(' — ')
    throw new Error(`share-media: ${detail || 'respuesta inválida'}`)
  }
  return result.urls ?? {}
}

// Mantiene firmadas las rutas propias que aparecen en `values` y devuelve una
// función para resolver cualquier valor guardado a su URL utilizable. Los
// valores que no son del bucket (URLs externas, data:, audio: local) se
// devuelven tal cual.
export function useSignedMedia(values: string[], shareToken?: string) {
  // El llamador construye el array en cada render, así que se memoiza a partir
  // de su representación estable (mismo contenido → mismas rutas).
  const valuesKey = values.join('\n')
  const paths = useMemo(() => {
    const unique = new Set<string>()
    for (const value of valuesKey ? valuesKey.split('\n') : []) {
      const path = storagePathOf(value)
      if (path) unique.add(path)
    }
    return [...unique].sort()
  }, [valuesKey])

  const [urls, setUrls] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!supabaseEnabled || paths.length === 0) {
      setUrls({})
      return
    }
    let cancelled = false
    let timer: number | undefined
    const run = async () => {
      const cache = readCache()
      const now = Date.now()
      // 1) Reutiliza las firmas que siguen vigentes: al ser la MISMA URL que en
      //    la carga anterior, el navegador sirve la imagen desde su caché HTTP
      //    en lugar de volver a descargarla.
      const reuse: Record<string, string> = {}
      const pending: string[] = []
      for (const path of paths) {
        const entry = cache[path]
        if (entry && entry.expiresAt - now > REFRESH_MARGIN_MS) reuse[path] = entry.url
        else pending.push(path)
      }
      if (Object.keys(reuse).length > 0) setUrls(previous => ({ ...previous, ...reuse }))

      if (pending.length === 0) {
        // Todo vigente: solo queda renovar antes de que caduque lo más próximo.
        const nextExpiry = Math.min(...paths.map(path => cache[path].expiresAt))
        timer = window.setTimeout(run, Math.max(nextExpiry - now - REFRESH_MARGIN_MS, RETRY_MS))
        return
      }

      try {
        // 2) Solo se firman las rutas que no estaban en la caché.
        const signed = shareToken
          ? await signWithShareToken(shareToken, pending)
          : await signWithSession(pending)
        if (cancelled) return
        const expiresAt = Date.now() + SIGNED_TTL_SECONDS * 1000
        for (const [path, url] of Object.entries(signed)) cache[path] = { url, expiresAt }
        pruneCache(cache)
        writeCache(cache)
        setUrls(previous => ({ ...previous, ...signed }))
        timer = window.setTimeout(run, SIGNED_TTL_SECONDS * 1000 - REFRESH_MARGIN_MS)
      } catch (error) {
        // Fallo puntual (red, caducidad): se reintenta sin bloquear la vista.
        console.error('No se pudieron firmar los medios del álbum:', error)
        if (!cancelled) timer = window.setTimeout(run, RETRY_MS)
      }
    }
    run()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [paths, shareToken])

  return useCallback((value: string) => {
    const path = storagePathOf(value)
    if (!path) return value
    return urls[path] ?? ''
  }, [urls])
}
