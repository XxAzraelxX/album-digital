import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import Root from './Root'
import { hasAnalyticsConsent, onCookieConsentChange } from './CookieConsent'
import { removeVercelAnalytics } from './analytics'
import './styles.css'

// La analítica solo se carga si el usuario aceptó las cookies opcionales. Al
// retirar el consentimiento se desmonta y se limpia el script y sus datos.
function GatedAnalytics() {
  const [enabled, setEnabled] = useState(hasAnalyticsConsent)
  // Recuerda si llegó a activarse para limpiar solo cuando se revoca.
  const wasEnabled = useRef(enabled)

  useEffect(() => onCookieConsentChange(() => setEnabled(hasAnalyticsConsent())), [])

  useEffect(() => {
    if (!enabled && wasEnabled.current) removeVercelAnalytics()
    wasEnabled.current = enabled
  }, [enabled])

  if (!enabled) return null
  return <Analytics />
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
    <GatedAnalytics />
  </React.StrictMode>,
)
