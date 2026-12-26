import type { Peer, SyncStatus } from './realtimeProvider'
import { peerColor } from './peerColor'

type CollaboratorsBarProps = {
  /** Colaboradores conectados, sin contar al usuario actual. */
  peers: Peer[]
  /** Estado de la conexión en tiempo real. */
  status: SyncStatus
}

const STATUS_LABEL: Record<SyncStatus, string> = {
  connecting: 'Conectando…',
  connected: 'En línea',
  disconnected: 'Sin conexión'
}

// Máximo de avatares visibles; el resto se resume como "+N".
const MAX_VISIBLE = 4

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '·'
  const first = parts[0][0] ?? ''
  const last = parts.length > 1 ? parts[parts.length - 1][0] ?? '' : ''
  return `${first}${last}`.toUpperCase() || '·'
}

// Muestra quién más está editando el álbum ahora mismo, junto a un punto que
// refleja el estado de la conexión en tiempo real.
export default function CollaboratorsBar({ peers, status }: CollaboratorsBarProps) {
  const visible = peers.slice(0, MAX_VISIBLE)
  const hidden = peers.length - visible.length
  const title = peers.length
    ? `${peers.length + 1} personas en este álbum`
    : STATUS_LABEL[status]

  return (
    <div className="collaborators" title={title}>
      <span className={`collab-dot collab-${status}`} aria-label={STATUS_LABEL[status]} />
      <div className="collab-avatars">
        {visible.map(peer => (
          <span
            key={peer.key}
            className="collab-avatar"
            style={{ background: peerColor(peer.key), color: '#fff' }}
            title={peer.name.trim() || 'Colaborador'}
          >
            {peer.avatarUrl ? <img src={peer.avatarUrl} alt="" /> : initialsOf(peer.name)}
          </span>
        ))}
        {hidden > 0 && <span className="collab-avatar collab-extra">+{hidden}</span>}
      </div>
    </div>
  )
}
