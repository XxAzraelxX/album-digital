import { useEffect, useState } from 'react'
import { Check, Copy, Link2, Loader2, Mail, MessageCircle, Trash2, X } from 'lucide-react'
import { createShareLink, listShares, revokeShare } from './cloudAlbum'
import type { AlbumShare, SharePermission } from './cloudAlbum'

type ShareDialogProps = {
  albumId: string
  albumTitle: string
  onClose: () => void
}

// Enlace público del álbum con su token: ".../?album=<id>&share=<token>".
function buildShareUrl(albumId: string, token: string) {
  const { origin, pathname } = window.location
  return `${origin}${pathname}?album=${encodeURIComponent(albumId)}&share=${encodeURIComponent(token)}`
}

function describePermission(permission: SharePermission) {
  return permission === 'edit' ? 'Puede editar' : 'Solo ver'
}

// Traduce los códigos de error que devuelven las RPC a mensajes entendibles.
const SHARE_ERRORS: Record<string, string> = {
  auth_required: 'Inicia sesión para gestionar los enlaces.',
  invalid_permission: 'El permiso seleccionado no es válido.',
  forbidden: 'Solo el dueño del álbum puede crear enlaces.',
  not_found: 'El álbum o el enlace ya no existe.',
  expired: 'Este enlace ha caducado.',
  revoked: 'Este enlace ya se revocó.',
}

// Diálogo para generar y gestionar enlaces de compartición de un álbum.
export default function ShareDialog({ albumId, albumTitle, onClose }: ShareDialogProps) {
  const [shares, setShares] = useState<AlbumShare[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [permission, setPermission] = useState<SharePermission>('view')
  const [creating, setCreating] = useState(false)
  // Enlace recién creado: se muestra destacado con las acciones de enviar.
  // Se guarda con su token para poder retirarlo si se revoca.
  const [created, setCreated] = useState<{ token: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busyToken, setBusyToken] = useState<string | null>(null)

  // Carga los enlaces existentes al abrir.
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    listShares(albumId)
      .then(list => { if (!cancelled) setShares(list) })
      .catch(() => { if (!cancelled) setError('No se pudieron cargar los enlaces.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [albumId])

  // Permite cerrar con Escape.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleCreate() {
    if (creating) return
    setCreating(true)
    setError('')
    setCopied(false)
    try {
      const share = await createShareLink(albumId, permission)
      setShares(current => [share, ...current])
      setCreated({ token: share.token, url: buildShareUrl(albumId, share.token) })
    } catch (err) {
      console.error('No se pudo crear el enlace de compartición:', err)
      const code = err instanceof Error ? err.message : ''
      setError(SHARE_ERRORS[code] ?? 'No se pudo crear el enlace. Revisa la consola para ver el detalle.')
    } finally {
      setCreating(false)
    }
  }

  async function handleRevoke(token: string) {
    setBusyToken(token)
    setError('')
    try {
      await revokeShare(token)
      setShares(current => current.map(item => item.token === token ? { ...item, revoked: true } : item))
      // El enlace revocado deja de funcionar: se retira de las acciones de envío
      // para no copiar o mandar un enlace muerto.
      setCreated(current => current?.token === token ? null : current)
    } catch (err) {
      console.error('No se pudo revocar el enlace:', err)
      setError('No se pudo revocar el enlace.')
    } finally {
      setBusyToken(null)
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError('No se pudo copiar automáticamente. Selecciona el enlace y cópialo.')
    }
  }

  const message = created ? `Te comparto este álbum: ${created.url}` : ''

  // Solo se muestra el enlace más reciente de cada permiso ('view' / 'edit'):
  // `shares` llega ordenado de más nuevo a más antiguo, así que se conserva el
  // primero de cada tipo. Al crear uno nuevo sustituye al anterior en la lista.
  const recentShares = shares.filter((share, index) =>
    shares.findIndex(item => item.permission === share.permission) === index)

  return (
    <div className="confirm-backdrop" role="presentation" onClick={onClose}>
      <section
        className="confirm-card share-card"
        role="dialog"
        aria-modal="true"
        aria-label="Compartir álbum"
        onClick={event => event.stopPropagation()}
      >
        <button type="button" className="share-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        <h3>Compartir álbum</h3>
        <p>{albumTitle || 'Este álbum'}</p>

        <div className="share-permission" role="radiogroup" aria-label="Permiso del enlace">
          <button
            type="button"
            className={`share-permission-option${permission === 'view' ? ' active' : ''}`}
            role="radio"
            aria-checked={permission === 'view'}
            onClick={() => setPermission('view')}
          >
            <strong>Solo ver</strong>
            <span>Lo ven sin iniciar sesión. No pueden modificarlo.</span>
          </button>
          <button
            type="button"
            className={`share-permission-option${permission === 'edit' ? ' active' : ''}`}
            role="radio"
            aria-checked={permission === 'edit'}
            onClick={() => setPermission('edit')}
          >
            <strong>Puede editar</strong>
            <span>Debe iniciar sesión y podrá editarlo contigo.</span>
          </button>
        </div>

        <button type="button" className="auth-submit share-create" onClick={handleCreate} disabled={creating}>
          {creating ? <Loader2 size={16} className="auth-spin" /> : <Link2 size={15} />} Crear enlace
        </button>

        {created && (
          <div className="share-link">
            <input
              className="share-link-input"
              readOnly
              value={created.url}
              onFocus={event => event.target.select()}
              aria-label="Enlace para compartir"
            />
            <button type="button" className="outline-button" onClick={() => copyLink(created.url)}>
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copiado' : 'Copiar'}
            </button>
            <div className="share-link-actions">
              <a
                className="outline-button"
                href={`https://wa.me/?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle size={15} /> WhatsApp
              </a>
              <a
                className="outline-button"
                href={`mailto:?subject=${encodeURIComponent('Álbum compartido')}&body=${encodeURIComponent(message)}`}
              >
                <Mail size={15} /> Correo
              </a>
            </div>
          </div>
        )}

        {error && <p className="auth-error" role="alert">{error}</p>}

        <div className="share-list">
          <p className="share-list-title">Enlaces de este álbum</p>
          {loading ? (
            <div className="dashboard-loading"><span className="auth-spinner" /></div>
          ) : shares.length === 0 ? (
            <p className="field-help">Todavía no has creado ningún enlace.</p>
          ) : (
            recentShares.map(share => (
              <div className={`share-row${share.revoked ? ' revoked' : ''}`} key={share.token}>
                <div className="share-row-info">
                  <strong>{describePermission(share.permission)}</strong>
                  <span>{share.revoked ? 'Revocado' : 'Activo'}</span>
                </div>
                {!share.revoked && (
                  <>
                    <button
                      type="button"
                      className="icon-button"
                      title="Copiar enlace"
                      aria-label="Copiar enlace"
                      onClick={() => copyLink(buildShareUrl(albumId, share.token))}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-button share-revoke"
                      title="Revocar enlace"
                      aria-label="Revocar enlace"
                      disabled={busyToken === share.token}
                      onClick={() => handleRevoke(share.token)}
                    >
                      {busyToken === share.token ? <Loader2 size={14} className="auth-spin" /> : <Trash2 size={14} />}
                    </button>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        <button type="button" className="auth-link confirm-cancel" onClick={onClose}>Cerrar</button>
      </section>
    </div>
  )
}
