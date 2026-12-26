import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Check, CircleAlert, Loader2, LogOut, Trash2, Upload, X } from 'lucide-react'
import { useAuth } from './AuthProvider'
import { createThumbnailFile } from './imageOptimize'
import { ACCEPT, validateFile } from './fileValidation'
import { missingPasswordChecks } from './password'
import { accountHasPassword, clearAvatar, deleteAvatarFile, updateProfileNames, uploadAvatar } from './profile'
import type { Profile } from './profile'
import { turnstileSiteKey } from './supabase'
import Turnstile from './Turnstile'

type ProfilePanelProps = {
  profile: Profile | null
  onProfileChange: (patch: Partial<Profile>) => void
  onClose: () => void
}

function initialsOf(profile: Profile | null, email: string) {
  const name = `${profile?.firstName ?? ''} ${profile?.lastName ?? ''}`.trim()
  const source = name || email
  const parts = source.split(/\s+/).filter(Boolean)
  const letters = parts.slice(0, 2).map(part => part[0]?.toUpperCase() ?? '')
  return letters.join('') || '?'
}

export default function ProfilePanel({ profile, onProfileChange, onClose }: ProfilePanelProps) {
  const { session, signIn, signOut, updatePassword } = useAuth()
  const email = session?.user.email ?? ''
  const [firstName, setFirstName] = useState(profile?.firstName ?? '')
  const [lastName, setLastName] = useState(profile?.lastName ?? '')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile?.avatarUrl ?? null)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [captchaKey, setCaptchaKey] = useState(0)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  // true/false según el servidor; null mientras se consulta (o si la función
  // aún no está en la base de datos).
  const [passwordOnServer, setPasswordOnServer] = useState<boolean | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const missingChecks = missingPasswordChecks(newPassword)
  // `identities` solo enumera los proveedores de acceso (google, email...) y no
  // cambia al crear una contraseña, así que se usa solo como valor provisional.
  const identityHasPassword = session?.user.identities
    ? session.user.identities.some(identity => identity.provider === 'email')
    : Boolean((session?.user.app_metadata?.providers as string[] | undefined)?.includes('email'))
  const hasPassword = passwordOnServer ?? identityHasPassword
  const passwordLabel = hasPassword ? 'Cambiar contraseña' : 'Crear contraseña'

  // Pregunta al servidor si la cuenta ya tiene contraseña propia.
  useEffect(() => {
    let cancelled = false
    setPasswordOnServer(null)
    accountHasPassword()
      .then(value => { if (!cancelled) setPasswordOnServer(value) })
      .catch(err => { console.error('No se pudo comprobar si la cuenta tiene contraseña:', err) })
    return () => { cancelled = true }
  }, [session?.user.id])

  // Sincroniza el formulario cuando llega el perfil desde el servidor.
  useEffect(() => {
    setFirstName(profile?.firstName ?? '')
    setLastName(profile?.lastName ?? '')
  }, [profile?.id])

  useEffect(() => {
    setAvatarUrl(profile?.avatarUrl ?? null)
  }, [profile?.avatarUrl])

  async function handleAvatarFile(file?: File) {
    if (!file) return
    const check = await validateFile(file, 'image')
    if (!check.ok) {
      setError(check.message)
      return
    }
    setUploading(true)
    setError('')
    setInfo('')
    try {
      const optimized = await createThumbnailFile(file)
      const previous = avatarUrl
      const url = await uploadAvatar(optimized)
      if (url) {
        setAvatarUrl(url)
        onProfileChange({ avatarUrl: url })
        if (previous && previous !== url) deleteAvatarFile(previous).catch(() => undefined)
        setInfo('Foto de perfil actualizada.')
      }
    } catch {
      setError('No se pudo subir la foto. Revisa el bucket "avatars" y los permisos.')
    } finally {
      setUploading(false)
    }
  }

  async function handleRemoveAvatar() {
    if (!avatarUrl) return
    setUploading(true)
    setError('')
    setInfo('')
    try {
      await deleteAvatarFile(avatarUrl)
      await clearAvatar()
      setAvatarUrl(null)
      onProfileChange({ avatarUrl: null })
      setInfo('Foto de perfil eliminada.')
    } catch {
      setError('No se pudo quitar la foto de perfil.')
    } finally {
      setUploading(false)
    }
  }

  // Valida el formulario y abre la ventana de confirmación antes de guardar.
  function handleSave(event: FormEvent) {
    event.preventDefault()
    setError('')
    setInfo('')
    if (newPassword) {
      if (missingChecks.length) {
        setError(`La contraseña debe incluir: ${missingChecks.map(check => check.label.toLowerCase()).join(', ')}.`)
        return
      }
      if (newPassword !== confirmPassword) {
        setError('Las contraseñas no coinciden.')
        return
      }
      if (hasPassword && !currentPassword) {
        setError('Escribe tu contraseña actual para autorizar el cambio.')
        return
      }
      if (hasPassword && turnstileSiteKey && !captchaToken) {
        setError('Completa la verificación de seguridad.')
        return
      }
    } else if (confirmPassword) {
      setError('Escribe la nueva contraseña para confirmarla.')
      return
    }
    setConfirmOpen(true)
  }

  function resetPasswordFields() {
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setCaptchaToken('')
    setCaptchaKey(key => key + 1)
    setShowPassword(false)
  }

  // Guardado real, solo tras confirmar en la ventana de verificación.
  async function performSave() {
    setConfirmOpen(false)
    setSaving(true)
    setError('')
    setInfo('')
    try {
      // Cambiar la contraseña exige verificar antes la actual. Las cuentas
      // creadas con Google aún no tienen contraseña, así que se crea sin más.
      if (newPassword && hasPassword) {
        const reauth = await signIn({ email, password: currentPassword, captchaToken })
        setCaptchaToken('')
        setCaptchaKey(key => key + 1)
        if (reauth.error) {
          setError('La contraseña actual no es correcta.')
          return
        }
      }

      const first = firstName.trim()
      const last = lastName.trim()
      await updateProfileNames(first, last)
      onProfileChange({ firstName: first, lastName: last })
      if (newPassword) {
        const result = await updatePassword(newPassword)
        if (result.error) {
          setError(result.error)
          return
        }
        const existed = hasPassword
        resetPasswordFields()
        // Ya tiene contraseña: la etiqueta pasa a "Cambiar contraseña".
        setPasswordOnServer(true)
        setInfo(existed ? 'Datos y contraseña actualizados.' : 'Contraseña creada. Ya puedes iniciar sesión con tu correo.')
      } else {
        setInfo('Datos guardados.')
      }
    } catch {
      setError('No se pudieron guardar los datos.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="profile-backdrop" onClick={onClose}>
        <section className="profile-card" role="dialog" aria-modal="true" aria-label="Mi perfil" onClick={event => event.stopPropagation()}>
          <div className="profile-header">
            <div>
              <p className="eyebrow">MI PERFIL</p>
              <h2>Tu cuenta</h2>
            </div>
            <button className="icon-button" onClick={onClose} aria-label="Cerrar perfil"><X size={19} /></button>
          </div>

          <div className="profile-avatar-block">
            <div className="profile-avatar">
              {avatarUrl
                ? <img src={avatarUrl} alt="Foto de perfil" />
                : <span>{initialsOf(profile, email)}</span>}
              {uploading && <span className="profile-avatar-loading"><Loader2 size={18} className="auth-spin" /></span>}
            </div>
            <div className="profile-avatar-actions">
              <button type="button" className="outline-button" disabled={uploading} onClick={() => fileRef.current?.click()}>
                <Upload size={15} /> Cambiar foto
              </button>
              {avatarUrl && (
                <button type="button" className="outline-button" disabled={uploading} onClick={handleRemoveAvatar}>
                  <Trash2 size={15} /> Quitar
                </button>
              )}
              <input ref={fileRef} type="file" accept={ACCEPT.image} hidden onChange={event => { handleAvatarFile(event.target.files?.[0]); event.target.value = '' }} />
            </div>
          </div>

          {error && <p className="auth-error" role="alert">{error}</p>}
          {info && <p className="auth-info" role="status">{info}</p>}

          <form className="profile-form" onSubmit={handleSave}>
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
            <label className="auth-field">
              <span>Correo</span>
              <input value={email} readOnly disabled />
            </label>

            {!showPassword && (
              <button type="button" className="auth-link password-toggle" onClick={() => setShowPassword(true)}>
                {passwordLabel}
              </button>
            )}

            {showPassword && (
              <>
                <div className="profile-section-head">
                  <span className="auth-field-label">{passwordLabel}</span>
                  <button type="button" className="auth-link" onClick={resetPasswordFields}>Cancelar</button>
                </div>
                {hasPassword && (
                  <label className="auth-field">
                    <span>Contraseña actual</span>
                    <input type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} autoComplete="current-password" placeholder="Tu contraseña actual" />
                  </label>
                )}
                <label className="auth-field">
                  <span>Nueva contraseña</span>
                  <input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" placeholder="Mínimo 8 caracteres" />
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
                  <input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" placeholder="Repite tu contraseña" />
                </label>
                {hasPassword && <Turnstile key={captchaKey} siteKey={turnstileSiteKey} onToken={setCaptchaToken} />}
              </>
            )}

            <button className="auth-submit" type="submit" disabled={saving}>
              {saving ? <Loader2 size={16} className="auth-spin" /> : <Check size={16} />} Guardar cambios
            </button>
          </form>

          <div className="profile-footer">
            <button type="button" className="outline-button full" onClick={() => signOut()}>
              <LogOut size={15} /> Cerrar sesión
            </button>
          </div>
        </section>
      </div>

      {confirmOpen && (
        <div className="confirm-backdrop" role="presentation">
          <section className="confirm-card" role="dialog" aria-modal="true" aria-label="Confirmar cambios">
            <h3>¿Guardar cambios?</h3>
            <p>Se actualizarán los datos de tu cuenta{newPassword ? ' y tu contraseña' : ''}. ¿Deseas continuar?</p>
            <div className="confirm-actions">
              <button type="button" className="outline-button" onClick={() => setConfirmOpen(false)}>Cancelar</button>
              <button type="button" className="auth-submit compact" disabled={saving} onClick={performSave}>
                {saving ? <Loader2 size={16} className="auth-spin" /> : <Check size={16} />} Confirmar
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
