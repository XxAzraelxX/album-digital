import { useState } from 'react'
import type { FormEvent } from 'react'
import { BookOpen, Loader2, CircleAlert } from 'lucide-react'
import { turnstileSiteKey } from './supabase'
import { useAuth } from './AuthProvider'
import { missingPasswordChecks } from './password'
import Turnstile from './Turnstile'

type Mode = 'signin' | 'signup'

// Logotipo de Google (lucide-react no incluye iconos de marca).
function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

export default function AuthScreen({ notice }: { notice?: string } = {}) {
  const { signIn, signUp, signInWithGoogle, requestPasswordReset } = useAuth()
  const [mode, setMode] = useState<Mode>('signin')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  // Cambiar la clave remonta el widget para pedir un token nuevo tras cada intento.
  const [captchaKey, setCaptchaKey] = useState(0)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const isSignup = mode === 'signup'
  const missingChecks = missingPasswordChecks(password)

  function switchMode(next: Mode) {
    setMode(next)
    setError('')
    setInfo('')
    setCaptchaToken('')
    setCaptchaKey(key => key + 1)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (submitting) return
    setError('')
    setInfo('')

    if (isSignup && (!firstName.trim() || !lastName.trim())) {
      setError('Escribe tu nombre y tus apellidos.')
      return
    }
    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (isSignup) {
      if (missingChecks.length) {
        setError(`La contraseña debe incluir: ${missingChecks.map(check => check.label.toLowerCase()).join(', ')}.`)
        return
      }
      if (password !== confirmPassword) {
        setError('Las contraseñas no coinciden.')
        return
      }
    }
    if (turnstileSiteKey && !captchaToken) {
      setError('Completa la verificación de seguridad.')
      return
    }

    setSubmitting(true)
    const result = isSignup
      ? await signUp({ email: email.trim(), password, firstName: firstName.trim(), lastName: lastName.trim(), captchaToken })
      : await signIn({ email: email.trim(), password, captchaToken })
    setSubmitting(false)
    setCaptchaToken('')
    setCaptchaKey(key => key + 1)

    if (result.error) {
      setError(result.error)
      return
    }
    if (result.needsConfirmation) {
      setInfo('Cuenta creada. Revisa tu correo para confirmar el registro y luego inicia sesión.')
      switchMode('signin')
    }
    // Si hay sesión, el gate de la app mostrará el álbum automáticamente.
  }

  async function handleGoogle() {
    setError('')
    setInfo('')
    const result = await signInWithGoogle()
    if (result.error) setError(result.error)
  }

  async function handleForgotPassword() {
    setError('')
    setInfo('')
    if (!email.trim()) {
      setError('Escribe tu correo para enviarte el enlace de recuperación.')
      return
    }
    const result = await requestPasswordReset(email.trim())
    if (result.error) {
      setError(result.error)
      return
    }
    setInfo('Te enviamos un correo con un enlace para restablecer tu contraseña.')
  }

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <a className="auth-brand" href="#" onClick={event => event.preventDefault()}>
          <span className="brand-mark"><BookOpen size={18} /></span>
          <span>MEMORIA <i>·</i> Álbum digital</span>
        </a>

        <div className="auth-tabs">
          <button type="button" className={!isSignup ? 'active' : ''} onClick={() => switchMode('signin')}>Iniciar sesión</button>
          <button type="button" className={isSignup ? 'active' : ''} onClick={() => switchMode('signup')}>Crear cuenta</button>
        </div>

        <h1>{isSignup ? 'Crea tu cuenta' : 'Bienvenido de nuevo'}</h1>
        <p className="auth-subtitle">
          {isSignup ? 'Guarda y comparte tus recuerdos en un solo lugar.' : 'Entra para ver y editar tus álbumes.'}
        </p>

        {error && <p className="auth-error" role="alert">{error}</p>}
        {info && <p className="auth-info" role="status">{info}</p>}
        {!error && !info && notice && <p className="auth-info" role="status">{notice}</p>}

        <form className="auth-form" onSubmit={handleSubmit}>
          {isSignup && (
            <div className="auth-row">
              <label className="auth-field">
                <span>Nombre</span>
                <input value={firstName} onChange={event => setFirstName(event.target.value)} autoComplete="given-name" placeholder="Ana" />
              </label>
              <label className="auth-field">
                <span>Apellidos</span>
                <input value={lastName} onChange={event => setLastName(event.target.value)} autoComplete="family-name" placeholder="García" />
              </label>
            </div>
          )}
          <label className="auth-field">
            <span>Correo</span>
            <input type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" placeholder="tucorreo@ejemplo.com" required />
          </label>
          <label className="auth-field">
            <span>Contraseña</span>
            <input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete={isSignup ? 'new-password' : 'current-password'} placeholder="Mínimo 8 caracteres" required />
          </label>

          {isSignup && (
            <>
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
            </>
          )}

          {!isSignup && (
            <div className="auth-forgot-row">
              <button type="button" className="auth-link" onClick={handleForgotPassword}>¿Olvidaste tu contraseña?</button>
            </div>
          )}

          <Turnstile key={captchaKey} siteKey={turnstileSiteKey} onToken={setCaptchaToken} />

          <button className="auth-submit" type="submit" disabled={submitting}>
            {submitting && <Loader2 size={16} className="auth-spin" />}
            {isSignup ? 'Crear cuenta' : 'Iniciar sesión'}
          </button>
        </form>

        <div className="auth-divider"><span>o</span></div>

        <button className="auth-google" type="button" onClick={handleGoogle} disabled={submitting}>
          <GoogleIcon /> Continuar con Google
        </button>

        <p className="auth-foot">
          {isSignup ? '¿Ya tienes cuenta? ' : '¿Aún no tienes cuenta? '}
          <button type="button" className="auth-link" onClick={() => switchMode(isSignup ? 'signin' : 'signup')}>
            {isSignup ? 'Inicia sesión' : 'Créala aquí'}
          </button>
        </p>
      </section>
    </main>
  )
}
