-- ════════════════════════════════════════════════════════════════
-- Migración: 0055_quitar_registro_sin_codigo.sql
-- Borra la versión de register_cliente_web que no pedía código (0052). Las
-- versiones viejas de la app siguen publicadas en Vercel y aún la usarían.
--
-- ⚠ Aplicar DESPUÉS de desplegar el código que manda p_codigo. Antes, nadie
--   podría registrarse desde la app. Requiere 0054.
-- ════════════════════════════════════════════════════════════════

drop function if exists public.register_cliente_web(text, text, text, text, text);
