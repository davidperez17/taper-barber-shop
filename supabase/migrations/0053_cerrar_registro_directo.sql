-- ════════════════════════════════════════════════════════════════
-- Migración: 0053_cerrar_registro_directo.sql
-- register_cliente deja de ser pública: con la llave pública de la app se
-- podía llamar directo y saltarse el límite de 0052.
--
-- ⚠ Aplicar DESPUÉS de desplegar el código que usa register_cliente_web. Antes,
--   nadie podría registrarse desde la app.
-- El mostrador sigue igual (sesión de staff = authenticated). Requiere 0052.
-- ════════════════════════════════════════════════════════════════

revoke execute on function public.register_cliente(text, text, text, text) from public, anon;
grant execute on function public.register_cliente(text, text, text, text) to authenticated, service_role;
