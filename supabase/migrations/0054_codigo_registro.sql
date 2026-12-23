-- ════════════════════════════════════════════════════════════════
-- Migración: 0054_codigo_registro.sql
--
-- 1. Crear una cuenta desde la app exige un código que da recepción: 6 dígitos,
--    un solo uso, vence en 30 minutos. Queda anotado qué empleado lo generó y
--    qué cuenta lo usó. El alta en mostrador no lo pide.
-- 2. El límite por conexión (0052) pasa a contar solo intentos fallidos: 10
--    cada 10 minutos. El tope de 3 cuentas por hora se quita, porque frenaría
--    a los clientes que se registran con código en el WiFi de la barbería.
-- 3. Canjear un premio de la ruleta exige una compra pagada anterior (girar ya
--    la exige desde 0051). Los premios ganados antes sin compra no se anulan.
--
-- Se aplica ANTES de desplegar el código: la versión sin código de
-- register_cliente_web sigue viva hasta 0055. Requiere 0049, 0051 y 0053.
-- ════════════════════════════════════════════════════════════════

-- ── 1. Códigos de registro ───────────────────────────────────────
create table if not exists codigos_registro (
  id         uuid primary key default extensions.gen_random_uuid(),
  codigo     text not null,
  creado_por uuid references staff (id) on delete set null,
  created_at timestamptz not null default now(),
  expira_en  timestamptz not null default now() + interval '30 minutes',
  usado_en   timestamptz,
  cliente_id uuid references clientes (id) on delete set null
);
-- Dos códigos sin usar nunca son iguales.
create unique index if not exists codigos_registro_vivo_key on codigos_registro (codigo) where usado_en is null;
alter table codigos_registro enable row level security;
revoke all on codigos_registro from public, anon, authenticated;

create or replace function public.generar_codigo_registro()
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_codigo text;
  v_id     uuid;
  v_bytes  bytea;
begin
  if not is_active_staff() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  delete from codigos_registro where usado_en is null and expira_en < now();

  loop
    -- Aleatorio criptográfico (random() es predecible).
    v_bytes  := gen_random_bytes(3);
    v_codigo := lpad(((get_byte(v_bytes, 0) * 65536 + get_byte(v_bytes, 1) * 256 + get_byte(v_bytes, 2)) % 1000000)::text, 6, '0');
    insert into codigos_registro (codigo, creado_por)
      values (v_codigo, (select id from staff where user_id = auth.uid() and activo limit 1))
      on conflict do nothing
      returning id into v_id;
    exit when v_id is not null;
  end loop;
  return v_codigo;
end;
$$;
revoke all on function public.generar_codigo_registro() from public, anon;
grant execute on function public.generar_codigo_registro() to authenticated;

-- ── 1 + 2. Registro desde la app, con código ─────────────────────
create or replace function public.register_cliente_web(
  p_conexion text,
  p_nombre   text,
  p_telefono text,
  p_correo   text,
  p_pin      text,
  p_codigo   text
)
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cliente clientes;
  v_intento bigint;
  v_espera  timestamptz;
  v_codigo  uuid;
begin
  if coalesce(p_conexion, '') = '' then
    raise exception 'conexión requerida' using errcode = '23514';
  end if;
  -- Una ráfaga en paralelo de la misma conexión se atiende de una en una.
  perform pg_advisory_xact_lock(hashtext('registro:' || p_conexion));

  delete from registro_intentos where created_at < now() - interval '1 day';

  -- Solo cuentan los intentos fallidos: con código, varios clientes se
  -- registran seguidos desde el WiFi de la barbería sin estorbarse.
  select created_at + interval '10 minutes' into v_espera from registro_intentos
    where conexion = p_conexion and not creada and created_at > now() - interval '10 minutes'
    order by created_at desc offset 9 limit 1;
  -- Lo bloqueado no se anota: insistir no alarga la espera.
  if v_espera is not null then
    return json_build_object('ok', false, 'error', 'limite',
      'segundos', ceil(extract(epoch from (v_espera - now())))::int);
  end if;

  insert into registro_intentos (conexion) values (p_conexion) returning id into v_intento;

  -- El código va antes que el teléfono: sin código no se puede averiguar qué
  -- números tienen cuenta. FOR UPDATE: dos registros no gastan el mismo.
  select id into v_codigo from codigos_registro
    where codigo = p_codigo and usado_en is null and expira_en > now()
    for update;
  if v_codigo is null then
    return json_build_object('ok', false, 'error', 'codigo_invalido');
  end if;

  -- Bloque propio: si el teléfono ya existe, el intento queda
  -- anotado y el código sigue sirviendo.
  begin
    v_cliente := register_cliente(p_nombre, p_telefono, p_correo, p_pin);
  exception
    when raise_exception then
      return json_build_object('ok', false, 'error', 'telefono_existe');
  end;

  update codigos_registro set usado_en = now(), cliente_id = v_cliente.id where id = v_codigo;
  update registro_intentos set creada = true where id = v_intento;
  return json_build_object('ok', true, 'qr_token', v_cliente.qr_token);
end;
$$;
revoke all on function public.register_cliente_web(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_cliente_web(text, text, text, text, text, text) to service_role;

-- ── 3. Canjear exige una compra pagada ───────────────────────────
create or replace function public.cliente_con_compra(p_cliente_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (select 1 from ventas where cliente_id = p_cliente_id and total > 0);
$$;
revoke all on function public.cliente_con_compra(uuid) from public, anon, authenticated;

-- Las tres siguientes: misma función de antes más esa condición.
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
      'canje_desde', g.canje_desde, 'disponible', g.canje_desde is null or g.canje_desde <= now(),
      'falta_compra', not cliente_con_compra(p_cliente_id)
    ) order by g.vence_en), '[]'::json)
    from ruleta_giros g
    where g.cliente_id = p_cliente_id and g.tipo <> 'nada' and not g.anulado
      and g.canjeado_en is null and g.vence_en > now()
      and (g.sucursal_id is null or g.sucursal_id = v_suc)
  );
end;
$$;

create or replace function public.ruleta_entregar(p_giro_id uuid, p_cliente_id uuid, p_sucursal_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_suc  uuid := caja_sucursal_efectiva(p_sucursal_id);  -- valida staff activo
  v_giro ruleta_giros;
begin
  if not cliente_con_compra(p_cliente_id) then
    raise exception 'Este premio pide una compra pagada. Registra primero la venta.' using errcode = '22023';
  end if;
  v_giro := ruleta_tomar_premio(p_giro_id, p_cliente_id, v_suc);
  if v_giro.tipo <> 'regalo' then
    raise exception 'Este premio se aplica al cobrar' using errcode = '22023';
  end if;
  update ruleta_giros
    set canjeado_en = now(), canjeado_por = (select id from staff where user_id = auth.uid() and activo limit 1)
    where id = v_giro.id;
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
  -- Antes de anotar esta venta: su propio cobro no cuenta como compra previa.
  if not cliente_con_compra(p_cliente_id) then
    raise exception 'Este premio pide una compra pagada anterior' using errcode = '22023';
  end if;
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

  -- Con barba en la venta (suelta o en combo) no hay premio: separar el combo en
  -- corte + barba salía más barato. Por nombre, para cubrir servicios nuevos.
  if exists (
    select 1 from venta_items vi join servicios s on s.id = vi.servicio_id
    where vi.venta_id = v_venta.id and vi.tipo = 'servicio' and s.nombre ilike '%barba%'
  ) then
    raise exception 'Este premio no aplica si la venta lleva barba' using errcode = '22023';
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
