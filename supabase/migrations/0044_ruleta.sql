-- ════════════════════════════════════════════════════════════════
-- Migración: 0044_ruleta.sql
-- Ruleta de premios en la app del cliente, con canje en caja.
--
-- Reglas:
--   · Cada visita pagada (venta con total > 0 y al menos 1 punto de lealtad,
--     la misma definición de "visita" de cliente_loyalty) da 1 giro.
--   · 1 giro de bienvenida por cliente. Por defecto se libera con su primera
--     visita pagada: el registro es abierto y no verifica el teléfono, así
--     que un giro al registrarse se podría repetir con números inventados.
--   · El sorteo ocurre AQUÍ. La app solo muestra el resultado.
--   · El premio vence a los N días y se canjea en la sucursal de la visita.
--   · Los giros no se guardan como saldo: se derivan de las ventas que aún no
--     tienen fila en ruleta_giros. Así las ventas offline y las anuladas
--     cuadran solas.
--   · record_venta NO cambia: record_venta_premio la llama y luego aplica el
--     descuento en la misma transacción.
--
-- Nace APAGADA (ruleta_config.activa = false): aplicar esta migración no
-- cambia nada para clientes ni cajeros. Para encenderla:
--   update ruleta_config set activa = true, inicia_en = now() where id = 1;
-- ════════════════════════════════════════════════════════════════

create table if not exists ruleta_config (
  id                         int primary key default 1 check (id = 1),
  activa                     boolean not null default false,
  -- Solo cuentan ventas desde esta fecha (si no, cada visita histórica daría giro).
  inicia_en                  timestamptz not null default now(),
  vigencia_dias              int not null default 15 check (vigencia_dias between 1 and 365),
  bienvenida                 boolean not null default true,
  bienvenida_requiere_visita boolean not null default true
);
insert into ruleta_config (id) values (1) on conflict (id) do nothing;

create table if not exists ruleta_premios (
  id          text primary key,           -- lib/ruleta.ts dibuja cada premio por este id
  nombre      text not null,
  tipo        text not null check (tipo in ('regalo', 'descuento_corte', 'nada')),
  -- % del precio de UN corte (100 = corte gratis). Solo descuento_corte.
  valor       numeric(5, 2) check (valor > 0 and valor <= 100),
  peso        int not null check (peso >= 0),
  tope_mensual int check (tope_mensual is null or tope_mensual >= 0),  -- null = sin tope
  orden       int not null default 0,
  check ((tipo = 'descuento_corte') = (valor is not null))
);
insert into ruleta_premios (id, nombre, tipo, valor, peso, orden) values
  ('mascarilla', 'Mascarilla gratis',     'regalo',          null, 40, 1),
  ('otro-anio',  'Inténtalo el otro año', 'nada',            null, 20, 2),
  ('peine',      'Peine de regalo',       'regalo',          null, 15, 3),
  ('desc35',     '35% de descuento',      'descuento_corte', 35,   15, 4),
  ('corte',      'Corte gratis',          'descuento_corte', 100,  10, 5)
on conflict (id) do nothing;

create table if not exists ruleta_giros (
  id             uuid primary key default extensions.gen_random_uuid(),
  cliente_id     uuid not null references clientes (id) on delete cascade,
  motivo         text not null check (motivo in ('visita', 'bienvenida')),
  venta_id       uuid references ventas (id) on delete set null,     -- la visita que dio el giro
  premio_id      text not null references ruleta_premios (id),
  -- Copia al ganar: si cambian el premio después, este vale no cambia.
  nombre         text not null,
  tipo           text not null,
  valor          numeric(5, 2),
  sucursal_id    uuid references sucursales (id) on delete restrict,  -- null = cualquiera
  created_at     timestamptz not null default now(),
  vence_en       timestamptz not null,
  canjeado_en    timestamptz,
  canjeado_por   uuid references staff (id) on delete set null,
  venta_canje_id uuid references ventas (id) on delete set null,
  anulado        boolean not null default false
);
create unique index if not exists ruleta_giros_venta_key on ruleta_giros (venta_id) where venta_id is not null;
create unique index if not exists ruleta_giros_bienvenida_key on ruleta_giros (cliente_id) where motivo = 'bienvenida';
create index if not exists ruleta_giros_cliente_idx on ruleta_giros (cliente_id, created_at desc);
create index if not exists ruleta_giros_canje_idx on ruleta_giros (venta_canje_id) where venta_canje_id is not null;
create index if not exists ruleta_giros_premio_idx on ruleta_giros (premio_id, created_at);

-- Todo pasa por las funciones definer: nadie lee ni escribe estas tablas directo.
alter table ruleta_config  enable row level security;
alter table ruleta_premios enable row level security;
alter table ruleta_giros   enable row level security;
revoke all on ruleta_config, ruleta_premios, ruleta_giros from public, anon, authenticated;

-- ── Internas ─────────────────────────────────────────────────────
-- Visitas pagadas del cliente que aún no usaron su giro.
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
    and not exists (select 1 from ruleta_giros g where g.venta_id = v.id);
$$;

create or replace function public.ruleta_bienvenida_disponible(p_cliente_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select c.bienvenida
    and not exists (select 1 from ruleta_giros g where g.cliente_id = p_cliente_id and g.motivo = 'bienvenida')
    and (not c.bienvenida_requiere_visita
         or exists (select 1 from ruleta_visitas_pendientes(p_cliente_id))
         or exists (select 1 from ruleta_giros g
                    where g.cliente_id = p_cliente_id and g.motivo = 'visita' and not g.anulado))
  from ruleta_config c where c.id = 1;
$$;

create or replace function public.ruleta_giros_disponibles(p_cliente_id uuid)
returns int
language sql
security definer
stable
set search_path = public
as $$
  select (select count(*) from ruleta_visitas_pendientes(p_cliente_id))::int
       + case when ruleta_bienvenida_disponible(p_cliente_id) then 1 else 0 end;
$$;

-- Peso vigente de cada premio: 0 si ya llegó a su tope del mes (hora GT).
create or replace function public.ruleta_pesos()
returns table (premio_id text, peso int)
language sql
security definer
stable
set search_path = public
as $$
  select p.id,
    case when p.tope_mensual is not null and (
      select count(*) from ruleta_giros g
      where g.premio_id = p.id and not g.anulado
        and g.created_at >= date_trunc('month', now() at time zone 'America/Guatemala') at time zone 'America/Guatemala'
    ) >= p.tope_mensual then 0 else p.peso end
  from ruleta_premios p;
$$;

-- ── Cliente (sesión = qr_token, como el resto de la PWA) ─────────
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

  insert into ruleta_giros (cliente_id, motivo, venta_id, premio_id, nombre, tipo, valor, sucursal_id, vence_en)
  values (
    v_cliente, v_motivo, v_visita.venta_id, v_premio.id, v_premio.nombre, v_premio.tipo, v_premio.valor, v_visita.sucursal_id,
    -- Vale todo el día en que vence, hora de Guatemala.
    ((now() at time zone 'America/Guatemala')::date + v_config.vigencia_dias + 1)::timestamp at time zone 'America/Guatemala'
      - interval '1 second'
  )
  returning * into v_giro;

  return json_build_object(
    'id', v_giro.id, 'premio_id', v_giro.premio_id, 'vence_en', v_giro.vence_en,
    'giros', ruleta_giros_disponibles(v_cliente));
end;
$$;

-- ── Caja ─────────────────────────────────────────────────────────
-- Premios que este cliente puede usar hoy en esta sucursal.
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
      'id', g.id, 'nombre', g.nombre, 'tipo', g.tipo, 'valor', g.valor, 'vence_en', g.vence_en
    ) order by g.vence_en), '[]'::json)
    from ruleta_giros g
    where g.cliente_id = p_cliente_id and g.tipo <> 'nada' and not g.anulado
      and g.canjeado_en is null and g.vence_en > now()
      and (g.sucursal_id is null or g.sucursal_id = v_suc)
  );
end;
$$;

-- Valida y bloquea un premio para canjearlo. Interna.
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
  if v_giro.vence_en <= now() then
    raise exception 'Este premio ya venció' using errcode = '22023';
  end if;
  if v_giro.sucursal_id is not null and v_giro.sucursal_id is distinct from p_sucursal_id then
    raise exception 'Este premio se canjea en otra sucursal' using errcode = '22023';
  end if;
  return v_giro;
end;
$$;

-- Regalos físicos (mascarilla, peine): se entregan, no tocan la venta.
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
  v_giro := ruleta_tomar_premio(p_giro_id, p_cliente_id, v_suc);
  if v_giro.tipo <> 'regalo' then
    raise exception 'Este premio se aplica al cobrar' using errcode = '22023';
  end if;
  update ruleta_giros
    set canjeado_en = now(), canjeado_por = (select id from staff where user_id = auth.uid() and activo limit 1)
    where id = v_giro.id;
end;
$$;

-- Cobro con un premio de descuento. Mismos parámetros que record_venta + el
-- premio; sin cupón ni canje de lealtad en la misma venta.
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

  -- Un solo corte (servicio que da sello): el más barato de la venta.
  select vi.* into v_item
  from venta_items vi join servicios s on s.id = vi.servicio_id
  where vi.venta_id = v_venta.id and vi.tipo = 'servicio' and s.puntos > 0 and vi.precio > 0
  order by vi.precio, vi.id limit 1;
  if v_item.id is null then
    raise exception 'Agrega un corte para usar este premio' using errcode = '22023';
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

-- ── Anular una venta deshace lo suyo ─────────────────────────────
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
  -- El premio que nació de esta venta se cae si aún no lo canjeó.
  update ruleta_giros set anulado = true where venta_id = old.id and canjeado_en is null;
  return old;
end;
$$;
drop trigger if exists trg_ruleta_borrar_venta on ventas;
create trigger trg_ruleta_borrar_venta
  before delete on ventas
  for each row execute function public.ruleta_al_borrar_venta();

-- ── Permisos ─────────────────────────────────────────────────────
revoke all on function public.ruleta_visitas_pendientes(uuid)            from public, anon, authenticated;
revoke all on function public.ruleta_bienvenida_disponible(uuid)         from public, anon, authenticated;
revoke all on function public.ruleta_giros_disponibles(uuid)             from public, anon, authenticated;
revoke all on function public.ruleta_pesos()                             from public, anon, authenticated;
revoke all on function public.ruleta_tomar_premio(uuid, uuid, uuid)      from public, anon, authenticated;
revoke all on function public.ruleta_al_borrar_venta()                   from public, anon, authenticated;
revoke all on function public.ruleta_premios_cliente(uuid, uuid)         from public, anon;
revoke all on function public.ruleta_entregar(uuid, uuid, uuid)          from public, anon;
revoke all on function public.record_venta_premio(uuid, uuid, uuid, metodo_pago, jsonb, uuid, uuid, timestamptz) from public, anon;
grant execute on function public.ruleta_estado(text) to anon, authenticated;
grant execute on function public.ruleta_girar(text)  to anon, authenticated;
grant execute on function public.ruleta_premios_cliente(uuid, uuid)      to authenticated;
grant execute on function public.ruleta_entregar(uuid, uuid, uuid)       to authenticated;
grant execute on function public.record_venta_premio(uuid, uuid, uuid, metodo_pago, jsonb, uuid, uuid, timestamptz) to authenticated;
