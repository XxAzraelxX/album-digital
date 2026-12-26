import { useCallback, useEffect, useState } from 'react'
import { Cookie, ShieldCheck } from 'lucide-react'
import { openLegalDoc } from './LegalDocs'

// Preferencias de cookies del usuario. Se guardan en el dispositivo para no
// volver a mostrarse la ventana una vez tomada la decisión.
const CONSENT_KEY = 'memoria.cookie-consent'
// Subir la versión obliga a aceptar de nuevo tras un cambio en la política.
const CONSENT_VERSION = 1
// Evento interno para reabrir la ventana desde el pie de página.
const OPEN_EVENT = 'memoria:cookie-preferences'
// Evento interno para avisar de cambios en el consentimiento (p. ej. a la analítica).
const CHANGE_EVENT = 'memoria:cookie-consent-change'

export type CookieConsent = {
  /** Cookies opcionales (preferencias y estadística) aceptadas. */
  analytics: boolean
  version: number
  date: string
}

// Reabre la ventana de preferencias (lo dispara el enlace del pie de página).
export function openCookiePreferences() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

// Devuelve la decisión guardada, o null si el usuario aún no ha elegido.
export function readCookieConsent(): CookieConsent | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as CookieConsent
    if (parsed.version !== CONSENT_VERSION || typeof parsed.analytics !== 'boolean') return null
    return parsed
  } catch {
    return null
  }
}

// true solo si el usuario aceptó las cookies opcionales (preferencias/estadística).
export function hasAnalyticsConsent(): boolean {
  return readCookieConsent()?.analytics === true
}

// Permite a otros módulos (p. ej. la analítica) reaccionar a cambios de decisión.
// Devuelve la función para dejar de escuchar.
export function onCookieConsentChange(listener: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, listener)
  return () => window.removeEventListener(CHANGE_EVENT, listener)
}

function saveCookieConsent(analytics: boolean) {
  try {
    const value: CookieConsent = { analytics, version: CONSENT_VERSION, date: new Date().toISOString() }
    localStorage.setItem(CONSENT_KEY, JSON.stringify(value))
  } catch {
    // Si el almacenamiento no está disponible, la ventana volverá a aparecer.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

// Ventana de aceptación de cookies. Aparece tras iniciar sesión o al abrir un
// álbum compartido, y bloquea hasta que el usuario decide.
export default function CookieConsentDialog() {
  const [visible, setVisible] = useState(() => !readCookieConsent())

  useEffect(() => {
    const open = () => setVisible(true)
    window.addEventListener(OPEN_EVENT, open)
    return () => window.removeEventListener(OPEN_EVENT, open)
  }, [])

  const decide = useCallback((analytics: boolean) => {
    saveCookieConsent(analytics)
    setVisible(false)
  }, [])

  if (!visible) return null

  return (
    <div className="consent-backdrop" role="presentation">
      <section
        className="consent-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="consent-title"
        aria-describedby="consent-desc"
      >
        <span className="consent-badge" aria-hidden="true"><Cookie size={22} /></span>
        <p className="eyebrow">TU PRIVACIDAD</p>
        <h2 id="consent-title">Cookies y datos</h2>
        <p id="consent-desc" className="consent-text">
          Usamos cookies necesarias para que el álbum funcione y, si lo permites, cookies para
          recordar tus preferencias y entender cómo se usa la aplicación. Tus recuerdos se guardan
          de forma segura y nunca se comparten con terceros sin tu consentimiento.
        </p>

        <ul className="consent-list">
          <li className="consent-item">
            <ShieldCheck size={17} aria-hidden="true" />
            <span><strong>Esenciales.</strong> Necesarias para iniciar sesión y guardar tus álbumes. Siempre activas.</span>
          </li>
          <li className="consent-item">
            <Cookie size={17} aria-hidden="true" />
            <span><strong>Preferencias y estadística.</strong> Mejoran tu experiencia y nos ayudan a entender qué funciona. Opcionales.</span>
          </li>
        </ul>

        <div className="consent-actions">
          <button type="button" className="outline-button" onClick={() => decide(false)}>Solo esenciales</button>
          <button type="button" className="auth-submit compact" onClick={() => decide(true)}>Aceptar todas</button>
        </div>

        <p className="consent-links">
          <button type="button" className="auth-link" onClick={() => openLegalDoc('cookies')}>Política de cookies</button>
          <span aria-hidden="true">·</span>
          <button type="button" className="auth-link" onClick={() => openLegalDoc('privacy')}>Política de privacidad</button>
        </p>
        <p className="consent-foot">Puedes cambiar tu elección en cualquier momento desde el pie de página.</p>
      </section>
    </div>
  )
}
