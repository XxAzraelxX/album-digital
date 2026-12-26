import { useEffect, useState } from 'react'
import { ImagePlus, Loader2, Plus, Share2, Trash2, TriangleAlert } from 'lucide-react'
import { createAlbum, deleteAlbum, listAlbums } from './cloudAlbum'
import type { AlbumSummary } from './cloudAlbum'
import { emptyAlbum } from './seed'
import HoldToConfirmButton from './HoldToConfirmButton'
import AppFooter from './AppFooter'
import ShareDialog from './ShareDialog'
import SignedImage from './SignedImage'
import TopBar from './TopBar'
import { useSignedMedia } from './signedMedia'
import type { Profile } from './profile'

type AlbumsDashboardProps = {
  profile: Profile | null
  onOpenProfile: () => void
  onOpenAlbum: (id: string) => void
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
}

// Panel "Mis álbumes": reúne, crea y abre los álbumes del usuario con sesión.
export default function AlbumsDashboard({ profile, onOpenProfile, onOpenAlbum }: AlbumsDashboardProps) {
  const [albums, setAlbums] = useState<AlbumSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [pending, setPending] = useState<AlbumSummary | null>(null)
  // Álbum cuyo diálogo de compartir está abierto (null = cerrado).
  const [sharing, setSharing] = useState<AlbumSummary | null>(null)
  // El bucket de medios es privado: las portadas se resuelven a URLs firmadas
  // con la sesión del usuario. Ver src/signedMedia.ts.
  const coverUrl = useSignedMedia(albums.map(album => album.coverImage))

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    listAlbums()
      .then(list => { if (!cancelled) setAlbums(list) })
      .catch(() => { if (!cancelled) setError('No se pudieron cargar tus álbumes.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  // Permite cerrar el diálogo de confirmación con Escape.
  useEffect(() => {
    if (!pending) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPending(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pending])

  async function handleCreate() {
    if (creating) return
    setCreating(true)
    setError('')
    try {
      const id = await createAlbum({ ...emptyAlbum, title: 'Nuevo álbum' })
      if (id) onOpenAlbum(id)
    } catch {
      setError('No se pudo crear el álbum. Inténtalo de nuevo.')
    } finally {
      setCreating(false)
    }
  }

  async function handleDelete() {
    if (!pending) return
    const album = pending
    setBusyId(album.id)
    setError('')
    try {
      await deleteAlbum(album.id)
      setAlbums(current => current.filter(item => item.id !== album.id))
      setPending(null)
    } catch {
      setError('No se pudo eliminar el álbum. Inténtalo de nuevo.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <main className="app-shell">
      <TopBar profile={profile} onOpenProfile={onOpenProfile}>
        <button className="outline-button" onClick={handleCreate} disabled={creating}>
          {creating ? <Loader2 size={15} className="auth-spin" /> : <Plus size={15} />} Nuevo álbum
        </button>
      </TopBar>

      <div className="dashboard">
        <header className="dashboard-head">
          <p className="eyebrow">MIS ÁLBUMES</p>
          <h1>Tu colección de recuerdos</h1>
          <p>Abre un álbum para editarlo o crea uno nuevo para empezar a guardar historias.</p>
        </header>

        {error && <p className="auth-error" role="alert">{error}</p>}

        {loading ? (
          <div className="dashboard-loading"><span className="auth-spinner" /></div>
        ) : albums.length === 0 ? (
          <div className="dashboard-empty">
            <ImagePlus size={30} strokeWidth={1.3} />
            <h2>Todavía no tienes álbumes</h2>
            <p>Crea tu primer álbum y empieza a llenarlo de fotografías y recuerdos.</p>
            <button className="auth-submit dashboard-empty-button" onClick={handleCreate} disabled={creating}>
              {creating ? <Loader2 size={16} className="auth-spin" /> : <Plus size={16} />} Crear mi primer álbum
            </button>
          </div>
        ) : (
          <div className="album-grid">
            {albums.map(album => (
              <article className="album-card" key={album.id}>
                <button className="album-card-open" onClick={() => onOpenAlbum(album.id)} aria-label={`Abrir ${album.title}`}>
                  <div className="album-card-cover">
                    {album.coverImage
                      ? <SignedImage src={album.coverImage} resolve={coverUrl} alt="" loading="lazy" />
                      : <span className="album-card-cover-empty"><ImagePlus size={26} strokeWidth={1.3} /></span>}
                  </div>
                  <div className="album-card-info">
                    <strong>{album.title || 'Álbum sin título'}</strong>
                    <span>{formatDate(album.updatedAt)}</span>
                  </div>
                </button>
                <div className="album-card-actions">
                  <div className="album-card-actions-row">
                    <button
                      className="album-card-action"
                      onClick={() => { setError(''); setSharing(album) }}
                      title="Compartir álbum"
                    >
                      <Share2 size={15} /> Compartir
                    </button>
                    <button
                      className="album-card-action danger"
                      onClick={() => { setError(''); setPending(album) }}
                      disabled={busyId === album.id}
                      title="Eliminar álbum"
                    >
                      {busyId === album.id ? <Loader2 size={15} className="auth-spin" /> : <Trash2 size={15} />} Eliminar
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        <p className="dashboard-hint"><TriangleAlert size={13} /> Cada cuenta solo ve y edita sus propios álbumes.</p>
      </div>

      {pending && (
        <div className="confirm-backdrop" role="presentation" onClick={() => setPending(null)}>
          <section className="confirm-card" role="dialog" aria-modal="true" aria-label="Eliminar álbum" onClick={event => event.stopPropagation()}>
            <h3>Eliminar álbum</h3>
            <p>¿Seguro que quieres eliminar «{pending.title || 'este álbum'}»? Las fotos y canciones también se borrarán. Esta acción no se puede deshacer.</p>
            <HoldToConfirmButton label="Mantén para eliminar" onConfirm={handleDelete} busy={busyId === pending.id} />
            <button type="button" className="auth-link confirm-cancel" onClick={() => setPending(null)}>Cancelar</button>
          </section>
        </div>
      )}

      {sharing && (
        <ShareDialog
          albumId={sharing.id}
          albumTitle={sharing.title}
          onClose={() => setSharing(null)}
        />
      )}

      <AppFooter />
    </main>
  )
}
