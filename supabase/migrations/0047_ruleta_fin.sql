-- ════════════════════════════════════════════════════════════════
-- Migración: 0047_ruleta_fin.sql
-- Fecha de fin de la ruleta: el 13 de enero de 2027 es el último día para girar.
--
--   · Desde las 00:00 del 14 (hora de Guatemala) nadie gira y la ruleta sale
--     de la app, sin que nadie tenga que apagarla.
--   · Quien ya ganó sigue viendo su premio hasta canjearlo o que venza. Con
--     ruleta_config.activa = false no lo vería: ese es el apagado de emergencia.
--   · La caja no cambia: los canjes no dependen de esta fecha.
--
-- No enciende ni apaga la ruleta. Requiere 0046.
-- ════════════════════════════════════════════════════════════════

alter table ruleta_config add column if not exists termina_en timestamptz;  -- null = sin fin
update ruleta_config
  set termina_en = '2027-01-14'::timestamp at time zone 'America/Guatemala'
  where id = 1;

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
    and (c.termina_en is null or now() < c.termina_en)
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
    and (not c.bienvenida_requiere_visita
         or exists (select 1 from ruleta_visitas_pendientes(p_cliente_id))
         or exists (select 1 from ruleta_giros g
                    where g.cliente_id = p_cliente_id and g.motivo = 'visita' and not g.anulado))
  from ruleta_config c where c.id = 1;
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
  v_config  ruleta_config;
  v_ganados json;
begin
  select * into v_config from ruleta_config where id = 1;
  if not coalesce(v_config.activa, false) then
    return null;
  end if;
  select id into v_cliente from clientes where id = cliente_id_por_sesion(p_qr_token) and activo;
  if v_cliente is null then
    return null;
  end if;

  select coalesce(json_agg(json_build_object(
    'id', g.id, 'premio_id', g.premio_id, 'nombre', g.nombre,
    'canje_desde', g.canje_desde, 'vence_en', g.vence_en, 'sucursal', s.nombre) order by g.vence_en), '[]'::json)
  into v_ganados
  from ruleta_giros g left join sucursales s on s.id = g.sucursal_id
  where g.cliente_id = v_cliente and g.tipo <> 'nada' and not g.anulado
    and g.canjeado_en is null and g.vence_en > now();

  -- Terminada: solo la sigue viendo quien tiene un premio por canjear.
  if v_config.termina_en <= now() and json_array_length(v_ganados) = 0 then
    return null;
  end if;
  select sum(peso) into v_total from ruleta_pesos();

  return json_build_object(
    'giros', ruleta_giros_disponibles(v_cliente),
    -- Ya usó su único giro (la app no debe prometerle otro).
    'ya_giro', v_config.una_vez
      and exists (select 1 from ruleta_giros g where g.cliente_id = v_cliente),
    'vigencia_dias', v_config.vigencia_dias,
    -- Probabilidad real de ahora mismo (con topes ya aplicados).
    'premios', (
      select coalesce(json_agg(json_build_object(
        'id', p.id, 'nombre', p.nombre,
        'prob', round(100.0 * w.peso / nullif(v_total, 0), 1)) order by p.orden), '[]'::json)
      from ruleta_premios p join ruleta_pesos() w on w.premio_id = p.id
    ),
    'ganados', v_ganados
  );
end;
$$;
