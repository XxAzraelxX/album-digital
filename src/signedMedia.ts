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

const SIGNED_TTL_SECONDS = 3600
const REFRESH_MARGIN_MS = 5 * 60 * 1000
const RETRY_MS = 30 * 1000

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
  if (error) throw error
  const result = data as { ok?: boolean; urls?: Record<string, string> } | null
  if (!result?.ok) throw new Error('No se pudieron firmar los archivos.')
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
      try {
        const signed = shareToken
          ? await signWithShareToken(shareToken, paths)
          : await signWithSession(paths)
        if (cancelled) return
        setUrls(signed)
        timer = window.setTimeout(run, SIGNED_TTL_SECONDS * 1000 - REFRESH_MARGIN_MS)
      } catch {
        // Fallo puntual (red, caducidad): se reintenta sin bloquear la vista.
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
