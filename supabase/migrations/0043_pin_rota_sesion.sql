-- ════════════════════════════════════════════════════════════════
-- Migración: 0043_pin_rota_sesion.sql
-- Requiere 0038 (código de activación) y 0040 (sesión rotativa).
-- Idempotente: se puede volver a correr.
--
-- 1. Crear el PIN con código cierra las demás sesiones. Antes
--    set_cliente_pin devolvía el mismo qr_token (= cookie de la PWA): si el
--    PIN se reiniciaba porque alguien más entró a la cuenta, esa persona
--    seguía dentro. Ahora se genera un token nuevo, sin periodo de gracia.
-- 2. Generar el código ya NO borra el PIN actual. Antes un "Reiniciar PIN"
--    pulsado por error dejaba al cliente fuera hasta pedir otro código.
--    Ahora el PIN viejo sigue sirviendo hasta que el cliente crea el nuevo
--    con el código (o el código vence). set_cliente_pin ya no exige que la
--    cuenta esté sin PIN: basta un código vigente, que solo genera el staff.
--    ⚠ Si el reset es por cuenta comprometida, quien sepa el PIN viejo puede
--      entrar hasta que el cliente use el código (normalmente en el
--      mostrador, en minutos). Al usarlo, toda sesión previa se cierra.
-- 3. set_cliente_pin devuelve json en vez de text (null/raise), para que la
--    app distinga código incorrecto (con intentos restantes), vencido y
--    cuenta inexistente:
--      {ok:true,  qr_token}
--      {ok:false, error:'codigo_incorrecto', restantes}
--      {ok:false, error:'codigo_vencido'}
--      {ok:false, error:'no_encontrado'}
--    El código de la app acepta ambas formas (text o json) durante el deploy.
-- ════════════════════════════════════════════════════════════════

-- ── 2. Generar código sin tocar el PIN actual ────────────────────
create or replace function public.generar_codigo_pin(p_cliente_id uuid)
returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cliente clientes;
  v_codigo  text;
  v_bytes   bytea;
begin
  if not is_active_staff() then
    raise exception 'No autorizado' using errcode = '42501';
  end if;
  select * into v_cliente from clientes where id = p_cliente_id for update;
  if v_cliente.id is null then
    raise exception 'Cliente no encontrado' using errcode = 'P0001';
  end if;
  if v_cliente.pin_hash is not null and not is_owner_admin() then
    raise exception 'Solo un admin puede restablecer el PIN de una cuenta que ya tiene' using errcode = '42501';
  end if;

  -- Aleatorio criptográfico (random() es predecible).
  v_bytes  := gen_random_bytes(3);
  v_codigo := lpad(((get_byte(v_bytes, 0) * 65536 + get_byte(v_bytes, 1) * 256 + get_byte(v_bytes, 2)) % 1000000)::text, 6, '0');
  update clientes
     set pin_codigo_hash = crypt(v_codigo, gen_salt('bf')),
         pin_codigo_expira = now() + interval '30 minutes',
         pin_codigo_fallos = 0
   where id = p_cliente_id;
  return v_codigo;
end;
$$;
revoke all on function public.generar_codigo_pin(uuid) from public, anon;
grant execute on function public.generar_codigo_pin(uuid) to authenticated;

-- ── 1 + 3. Crear PIN con código: rota sesión, devuelve json ──────
drop function if exists public.set_cliente_pin(text, text, text);

create function public.set_cliente_pin(p_telefono text, p_pin text, p_codigo text)
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_cliente clientes;
  v_token   text;
  v_fallos  int;
begin
  if p_pin !~ '^\d{6}$' then
    raise exception 'El PIN debe tener 6 dígitos' using errcode = '23514';
  end if;

  select * into v_cliente from clientes where telefono = tel_norm(p_telefono) for update;
  if v_cliente.id is null then
    return json_build_object('ok', false, 'error', 'no_encontrado');
  end if;
  if v_cliente.pin_codigo_hash is null or v_cliente.pin_codigo_expira < now() then
    return json_build_object('ok', false, 'error', 'codigo_vencido');
  end if;
  if crypt(coalesce(p_codigo, ''), v_cliente.pin_codigo_hash) <> v_cliente.pin_codigo_hash then
    -- 5 códigos erróneos invalidan el código (hay que pedir otro).
    v_fallos := v_cliente.pin_codigo_fallos + 1;
    update clientes
       set pin_codigo_fallos = v_fallos,
           pin_codigo_hash = case when v_fallos >= 5 then null else pin_codigo_hash end
     where id = v_cliente.id;
    if v_fallos >= 5 then
      return json_build_object('ok', false, 'error', 'codigo_vencido');
    end if;
    return json_build_object('ok', false, 'error', 'codigo_incorrecto', 'restantes', 5 - v_fallos);
  end if;

  update clientes
    set pin_hash = crypt(p_pin, gen_salt('bf')),
        pin_intentos = 0,
        pin_bloqueado_hasta = null,
        pin_codigo_hash = null,
        pin_codigo_expira = null,
        pin_codigo_fallos = 0,
        -- Sesión nueva: invalida cookies de cualquier otro teléfono.
        qr_token = encode(gen_random_bytes(24), 'hex'),
        sesion_rotada = true,
        qr_token_anterior = null,
        qr_token_anterior_hasta = null
    where id = v_cliente.id
    returning qr_token into v_token;

  return json_build_object('ok', true, 'qr_token', v_token);
end;
$$;
revoke all on function public.set_cliente_pin(text, text, text) from public;
grant execute on function public.set_cliente_pin(text, text, text) to anon, authenticated;
