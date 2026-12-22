-- ════════════════════════════════════════════════════════════════
-- Migración: 0048_ruleta_para_todos.sql
-- Todos los clientes con cuenta giran una vez, sin necesidad de haber pagado.
--
--   · Usa el giro de bienvenida (0044) sin exigir visita. Quien nunca ha
--     venido canjea en cualquier sucursal; los demás, en la de su última visita.
--   · Sigue siendo UN giro por cliente: con una_vez, la bienvenida no se suma
--     a un giro por visita, ni pendiente ni ya usado.
--   · Ojo: el registro no verifica el teléfono, así que alguien podría crear
--     varias cuentas. Freno disponible: ruleta_premios.tope_mensual.
--   · Para volver a exigir una visita pagada:
--     update ruleta_config set bienvenida = false where id = 1;
--
-- No enciende ni apaga la ruleta. Requiere 0047.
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

update ruleta_config set bienvenida = true, bienvenida_requiere_visita = false where id = 1;
