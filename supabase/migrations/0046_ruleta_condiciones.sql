-- ════════════════════════════════════════════════════════════════
-- Migración: 0046_ruleta_condiciones.sql
-- Dos condiciones de los premios de la ruleta:
--
--   · Corte gratis: se canjea solo del 1 al 31 de enero de 2027. Deja de
--     sortearse después del 28 para que quien lo gane alcance un día hábil
--     (el canje es de lunes a viernes y el 31 cae domingo).
--   · 35% y corte gratis: solo en cortes de cabello (servicios.ruleta_corte).
--     Antes valían en cualquier servicio con sello, incluido cabello + barba.
--     Un servicio nuevo nace en false: hay que marcarlo si es corte de cabello.
--
-- No enciende la ruleta. Requiere 0045.
-- ════════════════════════════════════════════════════════════════

alter table servicios add column if not exists ruleta_corte boolean not null default false;
update servicios set ruleta_corte = true where nombre ilike '%cabello%' and nombre not ilike '%barba%';

alter table ruleta_premios
  add column if not exists canje_desde   date,   -- null = desde que se gana
  add column if not exists canje_hasta   date,   -- null = vigencia_dias
  add column if not exists sortear_hasta date;   -- null = siempre
alter table ruleta_giros add column if not exists canje_desde timestamptz;

update ruleta_premios
  set canje_desde = '2027-01-01', canje_hasta = '2027-01-31', sortear_hasta = '2027-01-28'
  where id = 'corte';

-- Peso vigente: 0 si llegó a su tope del mes o ya no se sortea.
create or replace function public.ruleta_pesos()
returns table (premio_id text, peso int)
language sql
security definer
stable
set search_path = public
as $$
  select p.id,
    case when p.sortear_hasta < (now() at time zone 'America/Guatemala')::date then 0
         when p.tope_mensual is not null and (
      select count(*) from ruleta_giros g
      where g.premio_id = p.id and not g.anulado
        and g.created_at >= date_trunc('month', now() at time zone 'America/Guatemala') at time zone 'America/Guatemala'
    ) >= p.tope_mensual then 0 else p.peso end
  from ruleta_premios p;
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
        'canje_desde', g.canje_desde, 'vence_en', g.vence_en, 'sucursal', s.nombre) order by g.vence_en), '[]'::json)
      from ruleta_giros g left join sucursales s on s.id = g.sucursal_id
      where g.cliente_id = v_cliente and g.tipo <> 'nada' and not g.anulado
        and g.canjeado_en is null and g.vence_en > now()
    )
  );
end;
$$;

create or replace function public.ruleta_girar(p_qr_token text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cliente  uuid;
  v_visita   record;
  v_motivo   text := 'visita';
  v_total    int;
  v_tiro     numeric;
  v_premio   ruleta_premios;
  v_giro     ruleta_giros;
  v_config   ruleta_config;
begin
  select * into v_config from ruleta_config where id = 1;
  if not v_config.activa then
    raise exception 'La ruleta no está disponible' using errcode = 'P0001';
  end if;
  select id into v_cliente from clientes where id = cliente_id_por_sesion(p_qr_token) and activo;
  if v_cliente is null then
    raise exception 'No autorizado' using errcode = '42501';
  end if;

  -- Un sorteo a la vez en todo el negocio: dos teléfonos de la misma cuenta no
  -- gastan el mismo giro, y dos clientes no rebasan juntos el tope mensual.
  perform pg_advisory_xact_lock(hashtext('ruleta'));

  -- Primero la visita más vieja; la bienvenida al final.
  select * into v_visita from ruleta_visitas_pendientes(v_cliente) order by creada, venta_id limit 1;
  if v_visita.venta_id is null then
    if not ruleta_bienvenida_disponible(v_cliente) then
      raise exception 'No tienes giros' using errcode = 'P0001';
    end if;
    v_motivo := 'bienvenida';
    -- La sucursal de su última visita; sin visitas, cualquiera.
    select v.sucursal_id into v_visita.sucursal_id
    from ventas v where v.cliente_id = v_cliente order by v.created_at desc limit 1;
  end if;

  select sum(peso) into v_total from ruleta_pesos();
  if coalesce(v_total, 0) <= 0 then
    raise exception 'La ruleta no está disponible' using errcode = 'P0001';
  end if;
  v_tiro := random() * v_total;
  select p.* into v_premio
  from (
    select premio_id, peso, sum(peso) over (order by premio_id) as acumulado from ruleta_pesos()
  ) w join ruleta_premios p on p.id = w.premio_id
  where w.peso > 0 and v_tiro < w.acumulado
  order by w.acumulado limit 1;

  insert into ruleta_giros (cliente_id, motivo, venta_id, premio_id, nombre, tipo, valor, sucursal_id, canje_desde, vence_en)
  values (
    v_cliente, v_motivo, v_visita.venta_id, v_premio.id, v_premio.nombre, v_premio.tipo, v_premio.valor, v_visita.sucursal_id,
    v_premio.canje_desde::timestamp at time zone 'America/Guatemala',
    -- Vale todo el día en que vence, hora de Guatemala.
    (coalesce(v_premio.canje_hasta, (now() at time zone 'America/Guatemala')::date + v_config.vigencia_dias) + 1)::timestamp at time zone 'America/Guatemala'
      - interval '1 second'
  )
  returning * into v_giro;

  return json_build_object(
    'id', v_giro.id, 'premio_id', v_giro.premio_id, 'canje_desde', v_giro.canje_desde, 'vence_en', v_giro.vence_en,
    'giros', ruleta_giros_disponibles(v_cliente));
end;
$$;

create or replace function public.ruleta_premios_cliente(p_cliente_id uuid, p_sucursal_id uuid)
returns json
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_suc uuid := caja_sucursal_efectiva(p_sucursal_id);  -- valida staff activo
begin
  return (
    select coalesce(json_agg(json_build_object(
      'id', g.id, 'nombre', g.nombre, 'tipo', g.tipo, 'valor', g.valor, 'vence_en', g.vence_en,
      'canje_desde', g.canje_desde, 'disponible', g.canje_desde is null or g.canje_desde <= now()
    ) order by g.vence_en), '[]'::json)
    from ruleta_giros g
    where g.cliente_id = p_cliente_id and g.tipo <> 'nada' and not g.anulado
      and g.canjeado_en is null and g.vence_en > now()
      and (g.sucursal_id is null or g.sucursal_id = v_suc)
  );
end;
$$;

create or replace function public.ruleta_tomar_premio(p_giro_id uuid, p_cliente_id uuid, p_sucursal_id uuid)
returns ruleta_giros
language plpgsql
security definer
set search_path = public
as $$
declare
  v_giro ruleta_giros;
begin
  select * into v_giro from ruleta_giros where id = p_giro_id for update;
  if v_giro.id is null or v_giro.anulado or v_giro.tipo = 'nada' or v_giro.cliente_id <> p_cliente_id then
    raise exception 'Premio no encontrado' using errcode = '22023';
  end if;
  if v_giro.canjeado_en is not null then
    raise exception 'Este premio ya se canjeó' using errcode = '22023';
  end if;
  if v_giro.canje_desde > now() then
    raise exception 'Este premio se canjea a partir del %',
      to_char(v_giro.canje_desde at time zone 'America/Guatemala', 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_giro.vence_en <= now() then
    raise exception 'Este premio ya venció' using errcode = '22023';
  end if;
  if v_giro.sucursal_id is not null and v_giro.sucursal_id is distinct from p_sucursal_id then
    raise exception 'Este premio se canjea en otra sucursal' using errcode = '22023';
  end if;
  return v_giro;
end;
$$;

create or replace function public.record_venta_premio(
  p_giro_id     uuid,
  p_cliente_id  uuid,
  p_barbero_id  uuid,
  p_metodo      metodo_pago,
  p_items       jsonb,
  p_sucursal_id uuid,
  p_client_id   uuid default null,
  p_creado_en   timestamptz default null
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res   json;
  v_venta ventas;
  v_giro  ruleta_giros;
  v_item  venta_items;
  v_desc  numeric(10, 2);
begin
  v_res := record_venta(p_cliente_id, p_barbero_id, p_metodo, false, p_items, null, p_sucursal_id, p_client_id, p_creado_en);
  -- Reintento del mismo cobro: ya tiene su descuento.
  if coalesce((v_res->>'repetida')::boolean, false) then
    return v_res;
  end if;
  select * into v_venta from ventas where id = (v_res->>'id')::uuid for update;

  -- Si algo falla desde aquí, la excepción deshace también la venta.
  v_giro := ruleta_tomar_premio(p_giro_id, p_cliente_id, v_venta.sucursal_id);
  if v_giro.tipo <> 'descuento_corte' then
    raise exception 'Este premio se entrega aparte, no se descuenta' using errcode = '22023';
  end if;
  -- El corte gratis respeta el mismo horario que el de la tarjeta (0032).
  if v_giro.valor = 100 and not canje_abierto() then
    raise exception 'Canje fuera de horario: solo lunes a viernes de 10:30 a 19:30' using errcode = 'P0001';
  end if;

  -- Un solo corte de cabello (servicios.ruleta_corte): el más barato de la venta.
  select vi.* into v_item
  from venta_items vi join servicios s on s.id = vi.servicio_id
  where vi.venta_id = v_venta.id and vi.tipo = 'servicio' and s.ruleta_corte and vi.precio > 0
  order by vi.precio, vi.id limit 1;
  if v_item.id is null then
    raise exception 'Agrega un corte de cabello para usar este premio' using errcode = '22023';
  end if;

  v_desc := round(v_item.precio * v_giro.valor / 100, 2);
  update ventas set total = total - v_desc, descuento = descuento + v_desc
    where id = v_venta.id returning * into v_venta;
  -- El corte gratis no otorga sello (0030); el del 35% sí, porque se paga.
  if v_giro.valor = 100 then
    update venta_items set puntos = puntos - (puntos / cantidad) where id = v_item.id;
  end if;
  update ruleta_giros
    set canjeado_en = now(), canjeado_por = v_venta.registrado_por, venta_canje_id = v_venta.id
    where id = v_giro.id;

  return json_build_object('id', v_venta.id, 'total', v_venta.total, 'descuento', v_venta.descuento, 'created_at', v_venta.created_at);
end;
$$;
