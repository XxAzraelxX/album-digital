import { useEffect, useState } from 'react'
import AlbumView from './AlbumView'
import AlbumsDashboard from './AlbumsDashboard'
import ProfilePanel from './ProfilePanel'
import { useAuth } from './AuthProvider'
import { loadProfile } from './profile'
import type { Profile } from './profile'
import { supabaseEnabled } from './supabase'

// Espacio de trabajo: alterna entre el panel de álbumes y el lector, y mantiene
// el perfil del usuario compartido entre ambas vistas.
export default function App() {
  const { session } = useAuth()
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [activeAlbumId, setActiveAlbumId] = useState<string | null>(null)

  // Carga el perfil del usuario con sesión activa (nombre, apellidos y avatar).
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

  // Modo local (sin Supabase): un único álbum sin login ni panel de álbumes.
  if (!supabaseEnabled) return <AlbumView albumId={null} profile={null} />

  return (
    <>
      {activeAlbumId
        ? (
          <AlbumView
            key={activeAlbumId}
            albumId={activeAlbumId}
            profile={profile}
            onOpenProfile={() => setProfileOpen(true)}
            onExit={() => setActiveAlbumId(null)}
          />
        )
        : (
          <AlbumsDashboard
            profile={profile}
            onOpenProfile={() => setProfileOpen(true)}
            onOpenAlbum={setActiveAlbumId}
          />
        )}
      {profileOpen && session && (
        <ProfilePanel
          profile={profile}
          onProfileChange={patch => setProfile(current => ({
            ...(current ?? { id: session.user.id, firstName: '', lastName: '', avatarUrl: null }),
            ...patch
          }))}
          onClose={() => setProfileOpen(false)}
        />
      )}
    </>
  )
}
