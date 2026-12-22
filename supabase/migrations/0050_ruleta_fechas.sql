-- ════════════════════════════════════════════════════════════════
-- Migración: 0050_ruleta_fechas.sql
-- Fechas nuevas de la ruleta:
--
--   · El 15 de enero de 2027 es el último día para girar (antes el 13).
--     El texto de la app es ULTIMO_DIA en lib/ruleta.ts: cambiar los dos.
--   · Corte gratis y 35% de descuento: se canjean del 6 al 31 de enero de
--     2027. Antes el corte abría el 1 y el 35% valía 15 días desde el giro.
--   · Los ya ganados sin canjear pasan a las mismas fechas.
--
-- Mascarilla y peine no cambian. No enciende ni apaga la ruleta. Requiere 0049.
-- ════════════════════════════════════════════════════════════════

-- Corta a las 00:00 del 16, hora de Guatemala.
update ruleta_config
  set termina_en = '2027-01-16'::timestamp at time zone 'America/Guatemala'
  where id = 1;

update ruleta_premios
  set canje_desde = '2027-01-06', canje_hasta = '2027-01-31'
  where tipo = 'descuento_corte';

update ruleta_giros
  set canje_desde = '2027-01-06'::timestamp at time zone 'America/Guatemala',
      vence_en    = '2027-02-01'::timestamp at time zone 'America/Guatemala' - interval '1 second'
  where tipo = 'descuento_corte' and canjeado_en is null and not anulado;
