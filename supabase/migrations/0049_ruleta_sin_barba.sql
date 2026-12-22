-- 0049: el 35% y el corte gratis de la ruleta no se usan si la venta lleva barba.
-- Misma función de 0046 más esa condición. Los regalos (mascarilla, peine) no cambian.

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
