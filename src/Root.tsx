import { useEffect, useState } from 'react'
import App from './App'
import AlbumView from './AlbumView'
import AuthScreen from './AuthScreen'
import ResetPasswordScreen from './ResetPasswordScreen'
import { AuthProvider, useAuth } from './AuthProvider'
import CookieConsent from './CookieConsent'
import LegalDocs from './LegalDocs'
import { readSharedAlbum, redeemShare } from './cloudAlbum'
import { loadProfile } from './profile'
import type { Profile } from './profile'
import { supabaseEnabled } from './supabase'

// Decide qué pantalla mostrar según la sesión. Si Supabase no está configurado,
// la app sigue funcionando en modo local (sin autenticación), como antes.
function AuthGate() {
  const { loading, session, recovery } = useAuth()

  if (loading) {
    return (
      <div className="auth-loading">
        <span className="auth-spinner" />
      </div>
    )
  }
  if (recovery) return <ResetPasswordScreen />
  if (!session) return <AuthScreen />
  return (
    <>
      <App />
      <CookieConsent />
    </>
  )
}

// Lee el token de compartición de la URL (".../?album=<id>&share=<token>").
function readShareToken(): string | null {
  return new URLSearchParams(window.location.search).get('share')
}

// Vuelve a la aplicación "normal" quitando el token de la URL.
function exitShare() {
  window.location.href = window.location.pathname
}

type ResolvedShare = { albumId: string; mode: 'view' | 'edit'; shareToken?: string }

// Resuelve un enlace de compartición sin pasar por el AuthGate: el modo "ver"
// se abre sin sesión y el modo "editar" pide iniciar sesión y canjea el enlace.
function SharedAlbumEntry({ token }: { token: string }) {
  const { loading, session } = useAuth()
  const [status, setStatus] = useState<'loading' | 'invalid' | 'needs-auth' | 'ready'>('loading')
  const [resolved, setResolved] = useState<ResolvedShare | null>(null)
  // Perfil del colaborador con sesión: se publica en la presencia del álbum.
  const [profile, setProfile] = useState<Profile | null>(null)

  // Carga el perfil mientras hay sesión (para los avatares de colaboradores).
  useEffect(() => {
    if (!session) {
      setProfile(null)
      return
    }
    let cancelled = false
    loadProfile()
      .then(data => { if (!cancelled) setProfile(data) })
      .catch(() => { if (!cancelled) setProfile(null) })
    return () => { cancelled = true }
  }, [session])

  useEffect(() => {
    if (loading) return
    let cancelled = false
    setStatus('loading')

    readSharedAlbum(token)
      .then(async shared => {
        if (cancelled) return
        if (!shared) {
          setStatus('invalid')
          return
        }
        // Enlace de solo lectura: se abre tal cual, con o sin sesión.
        if (shared.permission === 'view') {
          setResolved({ albumId: shared.albumId, mode: 'view', shareToken: token })
          setStatus('ready')
          return
        }
        // Enlace de edición: requiere sesión; sin ella se muestra el login.
        if (!session) {
          setStatus('needs-auth')
          return
        }
        const redeemed = await redeemShare(token)
        if (cancelled) return
        if (!redeemed.ok) {
          setStatus('invalid')
          return
        }
        // Ya es colaborador: se abre como álbum editable normal.
        setResolved({ albumId: redeemed.albumId, mode: 'edit' })
        setStatus('ready')
      })
      .catch(() => { if (!cancelled) setStatus('invalid') })

    return () => { cancelled = true }
  }, [token, session, loading])

  if (status === 'loading') {
    return (
      <div className="auth-loading">
        <span className="auth-spinner" />
      </div>
    )
  }

  if (status === 'invalid') {
    return (
      <main className="auth-shell">
        <section className="auth-card">
          <h1>Enlace no disponible</h1>
          <p className="auth-subtitle">Este enlace de álbum no existe, ha caducado o se ha revocado.</p>
          <button className="auth-submit" type="button" onClick={exitShare}>Ir al inicio</button>
        </section>
      </main>
    )
  }

  if (status === 'needs-auth') {
    return <AuthScreen notice="Inicia sesión para editar este álbum compartido." />
  }

  if (status === 'ready' && resolved) {
    return (
      <>
        <AlbumView
          key={`${resolved.albumId}:${resolved.mode}`}
          albumId={resolved.albumId}
          profile={profile}
          mode={resolved.mode}
          shareToken={resolved.shareToken}
          onExit={exitShare}
        />
        <CookieConsent />
      </>
    )
  }

  return null
}

export default function Root() {
  if (!supabaseEnabled) {
    return (
      <>
        <App />
        <LegalDocs />
      </>
    )
  }
  const shareToken = readShareToken()
  return (
    <AuthProvider>
      {shareToken ? <SharedAlbumEntry token={shareToken} /> : <AuthGate />}
      <LegalDocs />
    </AuthProvider>
  )
}
