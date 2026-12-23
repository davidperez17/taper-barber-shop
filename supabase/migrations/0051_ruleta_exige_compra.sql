-- ════════════════════════════════════════════════════════════════
-- Migración: 0051_ruleta_exige_compra.sql
-- El giro de bienvenida exige al menos una compra pagada, de cualquier fecha.
--
--   · Hueco (2026-12-23): 0048 daba un giro a toda cuenta nueva y el registro
--     no verifica el teléfono, así que una persona creó varias cuentas hasta
--     sacar el corte gratis.
--   · No se usa bienvenida_requiere_visita: solo cuenta visitas desde
--     inicia_en y dejaría sin giro a casi todos los clientes de antes.
--   · Una compra solo la registra el staff, así que no se puede inventar
--     desde la app.
--
-- No enciende ni apaga la ruleta ni toca premios ganados. Requiere 0048.
-- Para revertir: volver a correr la función de 0048.
-- ════════════════════════════════════════════════════════════════

create or replace function public.ruleta_bienvenida_disponible(p_cliente_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select c.bienvenida
    and (c.termina_en is null or now() < c.termina_en)
    and exists (select 1 from ventas v where v.cliente_id = p_cliente_id and v.total > 0)
    and not exists (select 1 from ruleta_giros g where g.cliente_id = p_cliente_id and g.motivo = 'bienvenida')
    and (not c.una_vez
         or (not exists (select 1 from ruleta_giros g where g.cliente_id = p_cliente_id)
             and not exists (select 1 from ruleta_visitas_pendientes(p_cliente_id))))
    and (not c.bienvenida_requiere_visita
         or exists (select 1 from ruleta_visitas_pendientes(p_cliente_id))
         or exists (select 1 from ruleta_giros g
                    where g.cliente_id = p_cliente_id and g.motivo = 'visita' and not g.anulado))
  from ruleta_config c where c.id = 1;
$$;
