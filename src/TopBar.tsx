import type { ReactNode } from 'react'
import { BookOpen, ChevronLeft, User } from 'lucide-react'
import type { Profile } from './profile'

type TopBarProps = {
  /** Perfil del usuario con sesión activa; si falta no se muestra el botón. */
  profile?: Profile | null
  onOpenProfile?: () => void
  /** Si se pasa, muestra el botón de volver (por ejemplo, a "Mis álbumes"). */
  onBack?: () => void
  backLabel?: string
  /** Acciones alineadas a la derecha de la barra. */
  children?: ReactNode
}

// Barra superior compartida entre el panel de álbumes y el lector.
export default function TopBar({ profile, onOpenProfile, onBack, backLabel = 'Volver', children }: TopBarProps) {
  return (
    <header className="topbar">
      <div className="topbar-left">
        {onOpenProfile && (
          <button
            className="profile-trigger"
            onClick={onOpenProfile}
            title="Mi perfil"
            aria-label="Abrir mi perfil"
          >
            {profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <User size={16} />}
          </button>
        )}
        <a className="brand" href="#" onClick={event => event.preventDefault()}>
          <span className="brand-mark"><BookOpen size={18} /></span>
          <span>MEMORIA <i>·</i> Álbum digital</span>
        </a>
        {onBack && (
          <button className="back-button" onClick={onBack}>
            <ChevronLeft size={16} /> <span>{backLabel}</span>
          </button>
        )}
      </div>
      <div className="top-actions">{children}</div>
    </header>
  )
}
