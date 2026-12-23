// Requisitos de contraseña alineados con la configuración de Supabase.
export const passwordChecks = [
  { key: 'length', label: 'Mínimo 8 caracteres', test: (value: string) => value.length >= 8 },
  { key: 'lower', label: 'Una letra minúscula', test: (value: string) => /[a-z]/.test(value) },
  { key: 'upper', label: 'Una letra mayúscula', test: (value: string) => /[A-Z]/.test(value) },
  { key: 'digit', label: 'Un número', test: (value: string) => /\d/.test(value) },
  { key: 'symbol', label: 'Un símbolo', test: (value: string) => /[^A-Za-z0-9\s]/.test(value) },
]

// Devuelve los requisitos que aún no cumple la contraseña.
export function missingPasswordChecks(value: string) {
  return passwordChecks.filter(check => !check.test(value))
}
