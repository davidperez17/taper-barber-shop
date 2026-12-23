-- ════════════════════════════════════════════════════════════════
-- Migración: 0052_limite_registro.sql
-- Límite de registros por conexión (IP) desde la app del cliente:
--   · 3 cuentas creadas por hora.
--   · 10 intentos cada 10 minutos, contando los rechazados por teléfono
--     repetido (frena también probar números para ver cuáles existen).
--
-- El registro en mostrador (register_cliente con sesión de staff) no cuenta.
-- La IP no se guarda: llega ya convertida en un HMAC (lib/ip.ts) y las filas
-- se borran al día. Varias personas en el mismo WiFi comparten el límite.
--
-- Solo agrega: se aplica ANTES de desplegar el código. 0053 cierra la puerta
-- vieja y va DESPUÉS. Requiere 0037.
-- ════════════════════════════════════════════════════════════════

create table if not exists registro_intentos (
  id         bigint generated always as identity primary key,
  conexion   text not null,
  creada     boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists registro_intentos_idx on registro_intentos (conexion, created_at);
alter table registro_intentos enable row level security;
revoke all on registro_intentos from public, anon, authenticated;

create or replace function public.register_cliente_web(
  p_conexion text,
  p_nombre   text,
  p_telefono text,
  p_correo   text,
  p_pin      text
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
begin
  if coalesce(p_conexion, '') = '' then
    raise exception 'conexión requerida' using errcode = '23514';
  end if;
  -- Una ráfaga en paralelo de la misma conexión se atiende de una en una.
  perform pg_advisory_xact_lock(hashtext('registro:' || p_conexion));

  delete from registro_intentos where created_at < now() - interval '1 day';

  -- Cuándo se libera un lugar: al salir de la ventana el 10.º intento / la
  -- 3.ª cuenta contando desde el más reciente.
  select max(t) into v_espera from (
    (select created_at + interval '10 minutes' as t from registro_intentos
      where conexion = p_conexion and created_at > now() - interval '10 minutes'
      order by created_at desc offset 9 limit 1)
    union all
    (select created_at + interval '1 hour' from registro_intentos
      where conexion = p_conexion and creada and created_at > now() - interval '1 hour'
      order by created_at desc offset 2 limit 1)
  ) x;
  -- Lo bloqueado no se anota: insistir no alarga la espera.
  if v_espera is not null then
    return json_build_object('ok', false, 'error', 'limite',
      'segundos', ceil(extract(epoch from (v_espera - now())))::int);
  end if;

  insert into registro_intentos (conexion) values (p_conexion) returning id into v_intento;

  -- Bloque propio: si el teléfono ya existe, el intento queda anotado.
  begin
    v_cliente := register_cliente(p_nombre, p_telefono, p_correo, p_pin);
  exception
    when raise_exception then
      return json_build_object('ok', false, 'error', 'telefono_existe');
  end;

  update registro_intentos set creada = true where id = v_intento;
  return json_build_object('ok', true, 'qr_token', v_cliente.qr_token);
end;
$$;
-- Solo el servidor de la app: es quien conoce la IP real.
revoke all on function public.register_cliente_web(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.register_cliente_web(text, text, text, text, text) to service_role;
