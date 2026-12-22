-- ════════════════════════════════════════════════════════════════
-- Migración: 0045_ruleta_una_vez.sql
-- Un solo giro por cliente, para siempre (antes: uno por visita + bienvenida).
--
--   · El giro se libera con la primera visita pagada desde el lanzamiento.
--     No al registrarse: el registro no verifica el teléfono.
--   · Nunca hay segundo intento, ni si se anula la visita que dio el giro. En
--     ese caso el cliente conserva el premio que ya le salió (una anulación
--     suele ser una corrección de caja, y no podría volver a girar).
--   · Para volver a un giro por visita: update ruleta_config set una_vez = false;
--
-- No enciende la ruleta. Requiere 0044.
-- ════════════════════════════════════════════════════════════════

alter table ruleta_config add column if not exists una_vez boolean not null default true;
update ruleta_config set una_vez = true, bienvenida = false where id = 1;

-- Visitas pagadas que dan giro. Con una_vez: solo una, y solo si nunca giró.
create or replace function public.ruleta_visitas_pendientes(p_cliente_id uuid)
returns table (venta_id uuid, sucursal_id uuid, creada timestamptz)
language sql
security definer
stable
set search_path = public
as $$
  select v.id, v.sucursal_id, v.created_at
  from ventas v
  cross join ruleta_config c
  where c.id = 1
    and v.cliente_id = p_cliente_id
    and v.created_at >= c.inicia_en
    and v.total > 0
    and (select coalesce(sum(vi.puntos), 0) from venta_items vi where vi.venta_id = v.id) > 0
    and not exists (select 1 from ruleta_giros g where g.venta_id = v.id)
    and not (c.una_vez and exists (
      select 1 from ruleta_giros g where g.cliente_id = p_cliente_id))
  order by v.created_at, v.id
  limit (select case when una_vez then 1 end from ruleta_config where id = 1);  -- null = sin límite
$$;

create or replace function public.ruleta_estado(p_qr_token text)
returns json
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_cliente uuid;
  v_total   int;
begin
  if not exists (select 1 from ruleta_config where id = 1 and activa) then
    return null;
  end if;
  select id into v_cliente from clientes where id = cliente_id_por_sesion(p_qr_token) and activo;
  if v_cliente is null then
    return null;
  end if;
  select sum(peso) into v_total from ruleta_pesos();

  return json_build_object(
    'giros', ruleta_giros_disponibles(v_cliente),
    -- Ya usó su único giro (la app no debe prometerle otro).
    'ya_giro', (select una_vez from ruleta_config where id = 1)
      and exists (select 1 from ruleta_giros g where g.cliente_id = v_cliente),
    'vigencia_dias', (select vigencia_dias from ruleta_config where id = 1),
    -- Probabilidad real de ahora mismo (con topes ya aplicados).
    'premios', (
      select coalesce(json_agg(json_build_object(
        'id', p.id, 'nombre', p.nombre,
        'prob', round(100.0 * w.peso / nullif(v_total, 0), 1)) order by p.orden), '[]'::json)
      from ruleta_premios p join ruleta_pesos() w on w.premio_id = p.id
    ),
    'ganados', (
      select coalesce(json_agg(json_build_object(
        'id', g.id, 'premio_id', g.premio_id, 'nombre', g.nombre,
        'vence_en', g.vence_en, 'sucursal', s.nombre) order by g.vence_en), '[]'::json)
      from ruleta_giros g left join sucursales s on s.id = g.sucursal_id
      where g.cliente_id = v_cliente and g.tipo <> 'nada' and not g.anulado
        and g.canjeado_en is null and g.vence_en > now()
    )
  );
end;
$$;

-- Anular una venta: con una_vez el premio ganado no se cancela.
create or replace function public.ruleta_al_borrar_venta()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- El premio que se usó en esta venta vuelve al cliente.
  update ruleta_giros set canjeado_en = null, canjeado_por = null, venta_canje_id = null
    where venta_canje_id = old.id;
  -- Con un giro por visita, el premio que nació de esta venta se cae si no se canjeó.
  update ruleta_giros set anulado = true
    where venta_id = old.id and canjeado_en is null
      and not (select una_vez from ruleta_config where id = 1);
  return old;
end;
$$;
