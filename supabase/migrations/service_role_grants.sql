-- ============================================================================
-- Fase 6 · GRANT para service_role (arreglo del "permission denied")
-- ----------------------------------------------------------------------------
-- Motivo:
--   Desde el 30 de octubre de 2026, Supabase dejó de conceder privilegios
--   automáticos a las tablas NUEVAS del esquema `public`. Ese cambio quitó de
--   paso el GRANT por defecto de `service_role`, no solo el de `anon` y
--   `authenticated`.
--
--   Bypass de RLS y GRANTs son capas distintas: la Edge Function `share-media`
--   usa la clave de servicio (rol `service_role`, que sí salta RLS), pero le
--   faltaba el privilegio de tabla. Resultado:
--     permission denied for table album_shares (SQLSTATE 42501)
--
--   `album_shares` y `albums` se crearon después de esa fecha, así que hay que
--   conceder el acceso a `service_role` de forma explícita.
--
-- Qué concede:
--   Solo SELECT, y solo sobre las dos tablas que la función necesita:
--     - album_shares: token → album_id, revoked, expires_at
--     - albums:       user_id (define el prefijo de rutas firmadas)
--   No se toca `anon` ni `authenticated` (sus permisos no cambian).
--
-- Idempotente: se puede ejecutar varias veces sin efecto.
-- Ejecútalo en Supabase Studio → SQL Editor (o `supabase db push`).
-- ============================================================================

grant usage on schema public to service_role;

grant select on public.album_shares to service_role;
grant select on public.albums to service_role;

-- Evita que futuras tablas nuevas vuelvan a quedarse sin acceso para
-- service_role (el valor por defecto ya no las cubre).
alter default privileges in schema public grant select on tables to service_role;
