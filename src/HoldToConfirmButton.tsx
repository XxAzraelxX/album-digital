import { useEffect, useRef, useState } from 'react'
import { Loader2, Trash2 } from 'lucide-react'

// Botón que solo se activa tras mantenerlo presionado el tiempo indicado.
// Se usa en confirmaciones destructivas (eliminar álbum, eliminar página).
export default function HoldToConfirmButton({ label, onConfirm, busy }: { label: string; onConfirm: () => void; busy?: boolean }) {
  const HOLD_MS = 900
  const [progress, setProgress] = useState(0)
  const rafRef = useRef<number | null>(null)
  const startRef = useRef(0)
  const firedRef = useRef(false)

  function cancel() {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    rafRef.current = null
    firedRef.current = false
    setProgress(0)
  }

  useEffect(() => cancel, [])

  function begin() {
    if (busy || rafRef.current !== null) return
    firedRef.current = false
    startRef.current = performance.now()
    const tick = (now: number) => {
      const ratio = Math.min(1, (now - startRef.current) / HOLD_MS)
      setProgress(ratio)
      if (ratio >= 1) {
        rafRef.current = null
        if (!firedRef.current) {
          firedRef.current = true
          onConfirm()
        }
        return
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }

  const pct = progress * 100

  return (
    <button
      type="button"
      className="hold-button"
      disabled={busy}
      onPointerDown={begin}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={event => event.preventDefault()}
    >
      <span className="hold-fill" style={{ width: `${pct}%` }} aria-hidden="true" />
      <span className="hold-text hold-text-base">
        {busy ? <Loader2 size={15} className="auth-spin" /> : <Trash2 size={15} />} {busy ? 'Eliminando…' : label}
      </span>
      <span className="hold-text hold-text-fill" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }} aria-hidden="true">
        {busy ? <Loader2 size={15} className="auth-spin" /> : <Trash2 size={15} />} {busy ? 'Eliminando…' : label}
      </span>
    </button>
  )
}
