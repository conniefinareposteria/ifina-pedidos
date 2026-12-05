-- 060: Envíos puede recibir pagos en EFECTIVO del pedido. Ese efectivo lo trae el repartidor:
-- se descuenta de lo que se le debe (viajes + compras) hasta que la directora lo marque como entregado/descontado.
create table if not exists envio_efectivo (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  pedido_id bigint not null references pedidos(id) on delete cascade,
  monto numeric not null check (monto > 0),
  por uuid references auth.users(id),
  liquidado_at timestamptz
);
create index if not exists envio_efectivo_pedido_idx on envio_efectivo(pedido_id);
alter table envio_efectivo enable row level security;
drop policy if exists "envio_efectivo ver" on envio_efectivo;
create policy "envio_efectivo ver" on envio_efectivo for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','repartidor')));

-- Lo que falta del pedido (incluye el envío si no lo cobró el repartidor)
create or replace function pedido_falta(p pedidos) returns numeric language sql stable as $$
  select greatest(0, coalesce(p.precio, 0) + pedido_domicilio(p) - coalesce(p.anticipo, 0) - coalesce(p.pago_entrega, 0) - coalesce(p.descuento_entrega, 0)
    - (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x));
$$;

drop function if exists domicilios_lista(date, date);
create or replace function domicilios_lista(desde date, hasta date)
returns table (id bigint, folio bigint, fecha_entrega timestamptz, nombre_cliente text, telefono text, recibe_nombre text, recibe_telefono text,
  direccion text, direccion_detalle jsonb, categoria text, tamano_o_sabor text, sabor text, notas text, total_pedido numeric, falta numeric,
  domicilio_costo numeric, domicilio_quien text, domicilio_estado text, domicilio_pagado_at timestamptz, domicilio_pagado_a text, entregado boolean,
  envio_estado text, envio_recogido_at timestamptz, envio_entregado_at timestamptz, efectivo jsonb)
language plpgsql stable security definer set search_path = public as $$
declare v_rol text;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  if hasta - desde > 400 then raise exception 'Rango no permitido'; end if;
  return query
    select p.id, p.folio, p.fecha_entrega, p.nombre_cliente, p.telefono, p.recibe_nombre, p.recibe_telefono,
           p.direccion, p.direccion_detalle, p.categoria, p.tamano_o_sabor, p.sabor, p.notas,
           coalesce(p.precio, 0) + pedido_domicilio(p), pedido_falta(p),
           coalesce(p.domicilio_costo, 0), p.domicilio_quien, coalesce(p.domicilio_estado, 'pendiente'), p.domicilio_pagado_at, p.domicilio_pagado_a,
           coalesce(p.entregado, false),
           case when coalesce(p.entregado, false) then 'entregado' else coalesce(p.envio_estado, 'por_recoger') end, p.envio_recogido_at, p.envio_entregado_at,
           (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'monto', e.monto, 'fecha', e.created_at, 'liquidado_at', e.liquidado_at) order by e.id), '[]'::jsonb)
              from envio_efectivo e where e.pedido_id = p.id)
    from pedidos p
    where p.entrega = 'domicilio'
      and p.fecha_entrega >= (desde::timestamp at time zone 'America/Mazatlan')
      and p.fecha_entrega < ((hasta + 1)::timestamp at time zone 'America/Mazatlan')
    order by p.fecha_entrega;
end $$;
revoke execute on function domicilios_lista(date, date) from public, anon;
grant execute on function domicilios_lista(date, date) to authenticated;

-- Envíos recibió efectivo del cliente
create or replace function envio_cobrar_efectivo(p_id bigint, p_monto numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare v_rol text; v_p pedidos; v_falta numeric; v_id bigint;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  select * into v_p from pedidos where id = p_id and entrega = 'domicilio' for update;
  if v_p.id is null then raise exception 'Pedido no encontrado'; end if;
  v_falta := pedido_falta(v_p);
  if p_monto is null or p_monto <= 0 then raise exception 'Escribe cuánto recibiste'; end if;
  if p_monto > v_falta + 0.009 then raise exception 'Solo faltan % por pagar', to_char(v_falta, 'FM$999,999,990.00'); end if;
  insert into envio_efectivo (pedido_id, monto, por) values (p_id, p_monto, auth.uid()) returning id into v_id;
  update pedidos set pagos = coalesce(pagos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'monto', p_monto, 'metodo', 'efectivo', 'fecha', now(), 'origen', 'repartidor', 'por', 'repartidor', 'efectivo_id', v_id))
  where id = p_id;
  -- Si ya estaba entregado y con esto queda pagado, también queda entregado en el sistema
  update pedidos p set entregado = true, entregado_at = coalesce(p.entregado_at, now())
  where p.id = p_id and p.envio_estado = 'entregado' and not coalesce(p.entregado, false)
    and coalesce(p.precio, 0) - coalesce(p.anticipo, 0) - coalesce(p.pago_entrega, 0) - coalesce(p.descuento_entrega, 0)
      - (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x) <= 0.009;
  return v_id;
end $$;
revoke execute on function envio_cobrar_efectivo(bigint, numeric) from public, anon;
grant execute on function envio_cobrar_efectivo(bigint, numeric) to authenticated;

-- Deshacer un cobro en efectivo (solo si todavía no se entregó/descontó)
create or replace function envio_efectivo_deshacer(p_efectivo_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_rol text; v_e envio_efectivo;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  select * into v_e from envio_efectivo where id = p_efectivo_id;
  if v_e.id is null then raise exception 'No encontrado'; end if;
  if v_e.liquidado_at is not null then raise exception 'Ese efectivo ya se entregó; pídele a la directora que lo corrija'; end if;
  update pedidos set pagos = (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(coalesce(pagos, '[]'::jsonb)) x
      where coalesce((x->>'efectivo_id')::bigint, 0) <> p_efectivo_id)
  where id = v_e.pedido_id;
  delete from envio_efectivo where id = p_efectivo_id;
end $$;
revoke execute on function envio_efectivo_deshacer(bigint) from public, anon;
grant execute on function envio_efectivo_deshacer(bigint) to authenticated;

-- La directora marca el efectivo como entregado o descontado del pago
create or replace function envio_efectivo_liquidar(p_ids bigint[]) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  update envio_efectivo set liquidado_at = now() where id = any(p_ids) and liquidado_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function envio_efectivo_liquidar(bigint[]) from public, anon;
grant execute on function envio_efectivo_liquidar(bigint[]) to authenticated;
