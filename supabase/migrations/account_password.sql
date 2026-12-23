-- ============================================================================
-- ¿La cuenta tiene contraseña propia?
-- ----------------------------------------------------------------------------
-- Las cuentas creadas con Google (u otro proveedor) no tienen contraseña hasta
-- que el usuario crea una desde su perfil. Esa información NO viaja en el
-- objeto de sesión del cliente: `user.identities` solo enumera los proveedores
-- de acceso y no se actualiza al añadir una contraseña, por eso el perfil
-- seguía mostrando "Crear contraseña" aunque ya existiera.
--
-- Se resuelve con una función SECURITY DEFINER que consulta auth.users.
-- Debe ejecutarla un rol con acceso a ese esquema (el SQL Editor lo hace como
-- `postgres`).
--
-- Requisitos: multiuser_auth.sql
-- Ejecútalo en Supabase Studio → SQL Editor (es idempotente).
-- ============================================================================

create or replace function public.account_has_password()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select coalesce(
    (
      select u.encrypted_password is not null and length(u.encrypted_password) > 0
      from auth.users u
      where u.id = auth.uid()
    ),
    false
  );
$$;

-- Solo la propia persona puede consultarlo.
revoke all on function public.account_has_password() from public, anon;
grant execute on function public.account_has_password() to authenticated;
