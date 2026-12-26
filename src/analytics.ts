// Ciclo de vida de la analítica de Vercel en el navegador. El componente
// <Analytics /> inyecta el script; aquí está la limpieza que se ejecuta al
// retirar el consentimiento para no dejar rastro ni datos en el dispositivo.

// Prefijo que el SDK escribe en el atributo `data-sdkn` del script.
const SDK_ATTR_PREFIX = '@vercel/analytics'
// Fragmentos de la URL del script (producción y desarrollo).
const SRC_MARKERS = ['/_vercel/insights/script.js', 'va.vercel-scripts.com']
// Variables que el SDK crea en `window` (incluye la cola de eventos pendientes).
const GLOBALS = ['va', 'vaq', 'vam'] as const
// Prefijos de claves propias de la analítica en almacenamiento y cookies.
const STORAGE_PREFIXES = ['vercel', '_vercel']

function isAnalyticsScript(element: Element): boolean {
  const sdkn = element.getAttribute('data-sdkn') ?? ''
  if (sdkn.startsWith(SDK_ATTR_PREFIX)) return true
  const src = element.getAttribute('src') ?? ''
  return SRC_MARKERS.some(marker => src.includes(marker))
}

function purgeStorage(storage: Storage | undefined) {
  if (!storage) return
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index)
      if (!key) continue
      if (STORAGE_PREFIXES.some(prefix => key.toLowerCase().startsWith(prefix))) storage.removeItem(key)
    }
  } catch {
    // Almacenamiento no disponible (modo privado, políticas del navegador...).
  }
}

function purgeCookies() {
  try {
    for (const entry of document.cookie.split(';')) {
      const name = entry.split('=')[0]?.trim()
      if (!name) continue
      if (!STORAGE_PREFIXES.some(prefix => name.toLowerCase().startsWith(prefix))) continue
      for (const path of ['/', window.location.pathname]) {
        document.cookie = `${name}=; Max-Age=0; path=${path}`
      }
    }
  } catch {
    // Ignorar errores de acceso a cookies.
  }
}

// Elimina el script de analítica, sus variables globales y los datos que haya
// podido dejar en el navegador. Pensado para ejecutarse al retirar el
// consentimiento sin recargar la página.
export function removeVercelAnalytics() {
  if (typeof document === 'undefined') return
  for (const script of Array.from(document.head.querySelectorAll('script'))) {
    if (isAnalyticsScript(script)) script.remove()
  }
  for (const key of GLOBALS) {
    try {
      delete (window as unknown as Record<string, unknown>)[key]
    } catch {
      // Algunos navegadores no permiten eliminar ciertos globals; se ignora.
    }
  }
  purgeStorage(typeof localStorage !== 'undefined' ? localStorage : undefined)
  purgeStorage(typeof sessionStorage !== 'undefined' ? sessionStorage : undefined)
  purgeCookies()
}
