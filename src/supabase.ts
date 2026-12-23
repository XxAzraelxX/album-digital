import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ?? ''

export const supabaseEnabled = Boolean(supabaseUrl && supabaseAnonKey)
export const mediaBucket = import.meta.env.VITE_SUPABASE_MEDIA_BUCKET?.trim() || 'album-media'
// Clave pública (site key) de Cloudflare Turnstile. Si está vacía, el captcha
// se omite y la app funciona sin él (útil en entornos aún sin configurar).
export const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY?.trim() ?? ''

export const supabase = supabaseEnabled
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null
