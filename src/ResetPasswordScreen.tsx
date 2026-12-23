import { useState } from 'react'
import type { FormEvent } from 'react'
import { BookOpen, CircleAlert, Loader2 } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { missingPasswordChecks } from './password'

// Pantalla que se muestra cuando el usuario llega desde el enlace de
// recuperación de contraseña enviado por correo.
export default function ResetPasswordScreen() {
  const { updatePassword, clearRecovery, signOut } = useAuth()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const missingChecks = missingPasswordChecks(password)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setError('')
    if (missingChecks.length) {
      setError(`La contraseña debe incluir: ${missingChecks.map(check => check.label.toLowerCase()).join(', ')}.`)
      return
    }
    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.')
      return
    }
    setSubmitting(true)
    const result = await updatePassword(password)
    setSubmitting(false)
    if (result.error) {
      setError(result.error)
      return
    }
    // La sesión sigue activa: cerramos el modo recuperación y entra a la app.
    clearRecovery()
  }

  async function handleCancel() {
    await signOut()
    clearRecovery()
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <a className="auth-brand" href="#" onClick={event => event.preventDefault()}>
          <span className="brand-mark"><BookOpen size={18} /></span>
          <span>MEMORIA <i>·</i> Álbum digital</span>
        </a>

        <h1>Nueva contraseña</h1>
        <p className="auth-subtitle">Escribe y confirma tu nueva contraseña para recuperar el acceso.</p>

        {error && <p className="auth-error" role="alert">{error}</p>}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field">
            <span>Nueva contraseña</span>
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" placeholder="Mínimo 8 caracteres" required />
          </label>
          {missingChecks.length > 0 && (
            <ul className="auth-reqs" aria-live="polite">
              {missingChecks.map(check => (
                <li key={check.key} className="auth-req">
                  <CircleAlert size={13} aria-hidden="true" />
                  {check.label}
                </li>
              ))}
            </ul>
          )}
          <label className="auth-field">
            <span>Confirmar contraseña</span>
            <input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Repite tu contraseña" required />
          </label>

          <button className="auth-submit" type="submit" disabled={submitting}>
            {submitting && <Loader2 size={16} className="auth-spin" />}
            Guardar contraseña
          </button>
        </form>

        <p className="auth-foot">
          <button type="button" className="auth-link" onClick={handleCancel}>Cancelar</button>
        </p>
      </section>
    </main>
  )
}
