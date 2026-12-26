import { supabase } from './supabase'
import { uploadContentType } from './fileValidation'

// Bucket donde se guardan las fotos de perfil, en carpetas {user_id}/...
export const avatarsBucket = 'avatars'

export type Profile = {
  id: string
  firstName: string
  lastName: string
  avatarUrl: string | null
}

async function currentUserId() {
  const { data } = await supabase!.auth.getUser()
  return data.user?.id ?? null
}

export async function loadProfile(): Promise<Profile | null> {
  if (!supabase) return null
  const userId = await currentUserId()
  if (!userId) return null

  const { data, error } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, avatar_url')
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  return {
    id: userId,
    firstName: data?.first_name ?? '',
    lastName: data?.last_name ?? '',
    avatarUrl: data?.avatar_url ?? null,
  }
}

// ¿La cuenta tiene contraseña propia? Las cuentas creadas con Google no la
// tienen hasta que el usuario crea una; `session.user.identities` no lo refleja.
export async function accountHasPassword(): Promise<boolean> {
  if (!supabase) return false
  const { data, error } = await supabase.rpc('account_has_password')
  if (error) throw error
  return data === true
}

export async function updateProfileNames(firstName: string, lastName: string): Promise<void> {
  if (!supabase) return
  const userId = await currentUserId()
  if (!userId) throw new Error('No hay una sesión activa.')
  const { error } = await supabase
    .from('profiles')
    .update({ first_name: firstName, last_name: lastName })
    .eq('id', userId)
  if (error) throw error
}

// Sube la foto de perfil a {user_id}/avatar-<marca>.webp y guarda la URL en el perfil.
export async function uploadAvatar(file: File): Promise<string | null> {
  if (!supabase) return null
  const userId = await currentUserId()
  if (!userId) return null

  const path = `${userId}/avatar-${Date.now()}.webp`
  const { error: uploadError } = await supabase.storage.from(avatarsBucket).upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: uploadContentType(file),
  })
  if (uploadError) throw uploadError

  const url = supabase.storage.from(avatarsBucket).getPublicUrl(path).data.publicUrl
  const { error: updateError } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', userId)
  if (updateError) throw updateError
  return url
}

// Borra del bucket la foto indicada (por su URL pública), si pertenece al bucket de avatares.
export async function deleteAvatarFile(url: string | null): Promise<void> {
  if (!supabase || !url) return
  const prefix = supabase.storage.from(avatarsBucket).getPublicUrl('').data.publicUrl
  if (!url.startsWith(prefix)) return
  const path = url.slice(prefix.length).replace(/^\/+/, '')
  if (!path) return
  const { error } = await supabase.storage.from(avatarsBucket).remove([path])
  if (error) throw error
}

export async function clearAvatar(): Promise<void> {
  if (!supabase) return
  const userId = await currentUserId()
  if (!userId) throw new Error('No hay una sesión activa.')
  const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', userId)
  if (error) throw error
}
