import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, supabaseEnabled } from './supabase'

type AuthResult = { error?: string; needsConfirmation?: boolean }

type AuthContextValue = {
  session: Session | null
  loading: boolean
  /** true cuando el usuario llegó desde un enlace de recuperación de contraseña. */
  recovery: boolean
  signIn: (input: { email: string; password: string; captchaToken?: string }) => Promise<AuthResult>
  signUp: (input: { email: string; password: string; firstName: string; lastName: string; captchaToken?: string }) => Promise<AuthResult>
  signInWithGoogle: () => Promise<AuthResult>
  updatePassword: (password: string) => Promise<AuthResult>
  requestPasswordReset: (email: string) => Promise<AuthResult>
  clearRecovery: () => void
  signOut: () => Promise<void>
}

// Valor por defecto seguro: permite usar `useAuth` fuera del proveedor
// (por ejemplo, en modo local sin Supabase) sin lanzar errores.
const defaultAuth: AuthContextValue = {
  session: null,
  loading: false,
  recovery: false,
  signIn: async () => ({}),
  signUp: async () => ({}),
  signInWithGoogle: async () => ({}),
  updatePassword: async () => ({}),
  requestPasswordReset: async () => ({}),
  clearRecovery: () => undefined,
  signOut: async () => undefined,
}

const AuthContext = createContext<AuthContextValue>(defaultAuth)

export function useAuth() {
  return useContext(AuthContext)
}

// Mensajes de Supabase Auth traducidos a textos claros en español.
function translateAuthError(message: string) {
  const text = message.toLowerCase()
  if (text.includes('invalid login credentials')) return 'Correo o contraseña incorrectos.'
  if (text.includes('email not confirmed')) return 'Debes confirmar tu correo antes de iniciar sesión.'
  if (text.includes('user already registered') || text.includes('already been registered')) return 'Ya existe una cuenta con ese correo.'
  if (text.includes('password should be at least')) return 'La contraseña debe tener al menos 8 caracteres.'
  if (text.includes('character of each') || text.includes('password should contain')) return 'La contraseña debe incluir minúscula, mayúscula, un número y un símbolo.'
  if (text.includes('different from the old password')) return 'La nueva contraseña debe ser distinta a la anterior.'
  if (text.includes('captcha')) return 'No se pudo validar el captcha. Inténtalo de nuevo.'
  if (text.includes('rate limit') || text.includes('too many')) return 'Demasiados intentos. Espera unos minutos.'
  if (text.includes('provider is not enabled')) return 'El inicio de sesión con Google no está habilitado.'
  return message
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(supabaseEnabled)
  const [recovery, setRecovery] = useState(false)

  useEffect(() => {
    if (!supabase) return
    let active = true

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session ?? null)
      setLoading(false)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession)
      // El enlace de recuperación abre una sesión temporal en modo recuperación.
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setLoading(false)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    session,
    loading,
    recovery,
    async signIn({ email, password, captchaToken }) {
      if (!supabase) return { error: 'Supabase no está configurado.' }
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken },
      })
      return error ? { error: translateAuthError(error.message) } : {}
    },
    async signUp({ email, password, firstName, lastName, captchaToken }) {
      if (!supabase) return { error: 'Supabase no está configurado.' }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          captchaToken,
          data: { first_name: firstName, last_name: lastName },
        },
      })
      if (error) return { error: translateAuthError(error.message) }
      // Sin sesión significa que Supabase exige confirmar el correo.
      return { needsConfirmation: !data.session }
    },
    async signInWithGoogle() {
      if (!supabase) return { error: 'Supabase no está configurado.' }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin },
      })
      return error ? { error: translateAuthError(error.message) } : {}
    },
    async updatePassword(password) {
      if (!supabase) return { error: 'Supabase no está configurado.' }
      const { error } = await supabase.auth.updateUser({ password })
      return error ? { error: translateAuthError(error.message) } : {}
    },
    async requestPasswordReset(email) {
      if (!supabase) return { error: 'Supabase no está configurado.' }
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      })
      return error ? { error: translateAuthError(error.message) } : {}
    },
    clearRecovery() {
      setRecovery(false)
    },
    async signOut() {
      await supabase?.auth.signOut()
    },
  }), [session, loading, recovery])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
