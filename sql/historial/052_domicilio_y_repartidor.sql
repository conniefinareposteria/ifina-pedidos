-- 052: Servicio a domicilio (es del repartidor, no del negocio) y perfil Repartidor
-- Se puede correr más de una vez sin riesgo.

-- 1) Campos del domicilio en cada pedido
alter table pedidos add column if not exists domicilio_costo numeric not null default 0;      -- lo que cuesta el viaje (lo captura el negocio)
alter table pedidos add column if not exists domicilio_quien text;                             -- quién hizo el viaje (Pedro u otra persona)
alter table pedidos add column if not exists domicilio_estado text not null default 'pendiente';
  -- pendiente = el negocio se lo debe al repartidor · pagado = ya se le pagó · cobrado = el repartidor lo cobró directo al cliente
alter table pedidos add column if not exists domicilio_pagado_at timestamptz;
alter table pedidos add column if not exists domicilio_pagado_a text;                          -- a quién se le pagó (Pedro o quien hizo el viaje)
alter table pedidos drop constraint if exists domicilio_estado_valido;
alter table pedidos add constraint domicilio_estado_valido check (domicilio_estado in ('pendiente','pagado','cobrado'));

-- Lo que el cliente nos paga por el domicilio (si el repartidor lo cobró directo, ya no se nos debe)
create or replace function pedido_domicilio(p pedidos) returns numeric
language sql immutable as $$
  select case when coalesce(p.domicilio_estado, 'pendiente') = 'cobrado' then 0 else coalesce(p.domicilio_costo, 0) end;
$$;

-- 2) Perfil Repartidor: NO es personal del local (no ve ventas, clientes, cortes ni finanzas)
alter table perfiles drop constraint if exists rol_valido;
alter table perfiles add constraint rol_valido check (rol in ('director','colaborador','produccion','repartidor'));
create or replace function es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol <> 'repartidor');
$$;
grant execute on function es_personal() to authenticated;

create or replace function es_repartidor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol = 'repartidor');
$$;
grant execute on function es_repartidor() to authenticated;

-- 3) Lista de domicilios (la directora y el repartidor). El repartidor ve cliente, teléfono, dirección y el pedido.
create or replace function domicilios_lista(desde date, hasta date)
returns table (id bigint, folio bigint, fecha_entrega timestamptz, nombre_cliente text, telefono text, recibe_nombre text, recibe_telefono text,
               direccion text, categoria text, tamano_o_sabor text, sabor text, notas text, total_pedido numeric, falta numeric,
               domicilio_costo numeric, domicilio_quien text, domicilio_estado text, domicilio_pagado_at timestamptz, domicilio_pagado_a text, entregado boolean)
language plpgsql stable security definer set search_path = public as $$
declare v_rol text;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  if hasta - desde > 400 then raise exception 'Rango no permitido'; end if;
  return query
    select p.id, p.folio, p.fecha_entrega, p.nombre_cliente, p.telefono, p.recibe_nombre, p.recibe_telefono,
           p.direccion, p.categoria, p.tamano_o_sabor, p.sabor, p.notas,
           coalesce(p.precio, 0) + pedido_domicilio(p),
           greatest(0, coalesce(p.precio, 0) + pedido_domicilio(p) - coalesce(p.anticipo, 0) - coalesce(p.pago_entrega, 0) - coalesce(p.descuento_entrega, 0)
             - (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x)),
           coalesce(p.domicilio_costo, 0), p.domicilio_quien, coalesce(p.domicilio_estado, 'pendiente'), p.domicilio_pagado_at, p.domicilio_pagado_a,
           coalesce(p.entregado, false)
    from pedidos p
    where p.entrega = 'domicilio'
      and p.fecha_entrega >= (desde::timestamp at time zone 'America/Mazatlan')
      and p.fecha_entrega < ((hasta + 1)::timestamp at time zone 'America/Mazatlan')
    order by p.fecha_entrega;
end $$;
revoke execute on function domicilios_lista(date, date) from public, anon;
grant execute on function domicilios_lista(date, date) to authenticated;

-- 4) Cambiar el estado del pago del domicilio
--    Repartidor: solo puede decir "me lo pagó el cliente" (o deshacerlo). Directora: pagado / pendiente / cobrado.
create or replace function domicilio_marcar(p_ids bigint[], p_estado text, p_pagado_a text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_rol text; n integer;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  if p_estado not in ('pendiente','pagado','cobrado') then raise exception 'Estado inválido'; end if;
  if v_rol = 'repartidor' and p_estado = 'pagado' then raise exception 'Solo la directora marca lo que ya se le pagó'; end if;
  update pedidos set
    domicilio_estado = p_estado,
    domicilio_pagado_at = case when p_estado = 'pendiente' then null else now() end,
    domicilio_pagado_a = case when p_estado = 'pagado' then nullif(trim(coalesce(p_pagado_a, '')), '') when p_estado = 'cobrado' then 'cliente' else null end
  where id = any(p_ids) and entrega = 'domicilio'
    and (v_rol = 'director' or coalesce(domicilio_estado, 'pendiente') <> 'pagado');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function domicilio_marcar(bigint[], text, text) from public, anon;
grant execute on function domicilio_marcar(bigint[], text, text) to authenticated;

-- 5) Lo que se debe de un pedido ya incluye el domicilio (cobros en caja, liga de pago, sellos y cuenta del cliente)
create or replace function registrar_venta(
  p_fecha date, p_items jsonb, p_subtotal numeric, p_descuento numeric,
  p_total numeric, p_monto_local numeric, p_metodo text, p_pagos jsonb default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_id bigint; v_ped pedidos%rowtype; v_cobrado numeric; v_falta numeric; v_entregar boolean; v_pagos numeric; v_anticipo boolean;
  v_suma numeric;
begin
  if not es_personal() then
    raise exception 'Sin permiso';
  end if;
  if p_total > 0 and p_metodo is null then
    raise exception 'Falta el método de pago';
  end if;
  if p_metodo = 'mixto' then
    if p_pagos is null or jsonb_typeof(p_pagos) <> 'array' or jsonb_array_length(p_pagos) < 2 then
      raise exception 'Faltan los montos del pago diferido';
    end if;
    select coalesce(sum((x->>'monto')::numeric), 0) into v_suma from jsonb_array_elements(p_pagos) x;
    if abs(v_suma - p_total) > 0.01 then raise exception 'Los montos del pago diferido no suman el total'; end if;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if it->>'tipo' = 'pedido' then
      select * into v_ped from pedidos where id = (it->>'pedido_id')::bigint for update;
      if not found then raise exception 'El pedido ya no existe'; end if;
      if v_ped.entregado then raise exception 'El pedido de % ya estaba entregado', v_ped.nombre_cliente; end if;
      v_cobrado := coalesce((it->>'cobrado')::numeric, 0);
      v_anticipo := coalesce((it->>'anticipo')::boolean, false);
      v_entregar := coalesce((it->>'entregar')::boolean, true);
      if v_anticipo then
        update pedidos set
          pagos = coalesce(pagos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
            'monto', v_cobrado, 'metodo', p_metodo, 'fecha', now(), 'origen', 'punto de venta', 'tipo', 'anticipo'))
        where id = v_ped.id;
      else
        select coalesce(sum((x->>'monto')::numeric), 0) into v_pagos from jsonb_array_elements(coalesce(v_ped.pagos, '[]'::jsonb)) x;
        v_falta := greatest(0, coalesce(v_ped.precio,0) + pedido_domicilio(v_ped) - coalesce(v_ped.anticipo,0)
                   - coalesce(v_ped.pago_entrega,0) - coalesce(v_ped.descuento_entrega,0) - v_pagos);
        update pedidos set
          pago_entrega = coalesce(pago_entrega,0) + v_cobrado,
          metodo_entrega = case when v_cobrado > 0 then p_metodo else metodo_entrega end,
          descuento_entrega = coalesce(descuento_entrega,0) + greatest(0, v_falta - v_cobrado),
          entregado = case when v_entregar then true else entregado end,
          entregado_at = case when v_entregar then now() else entregado_at end
        where id = v_ped.id;
      end if;
    end if;
  end loop;
  insert into ventas (fecha, items, subtotal, descuento, total, monto_local, monto_pedidos, metodo_pago, pagos)
  values (p_fecha, p_items, p_subtotal, p_descuento, p_total, p_monto_local, p_total - p_monto_local, p_metodo,
          case when p_metodo = 'mixto' then p_pagos else null end)
  returning id into v_id;
  return v_id;
end $$;

create or replace function registrar_pago_folio(p_folio bigint, p_monto numeric, p_transferencia bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare r record; resto numeric := p_monto; falta numeric; v_primero bigint; v_ultimo bigint; pone numeric;
begin
  if p_monto is null or p_monto <= 0 then raise exception 'Monto inválido'; end if;
  for r in select * from pedidos where folio = p_folio order by id loop
    v_primero := coalesce(v_primero, r.id); v_ultimo := r.id;
    falta := greatest(0, coalesce(r.precio,0) + pedido_domicilio(r) - coalesce(r.anticipo,0) - coalesce(r.pago_entrega,0) - coalesce(r.descuento_entrega,0)
      - (select coalesce(sum((x->>'monto')::numeric),0) from jsonb_array_elements(coalesce(r.pagos,'[]'::jsonb)) x));
    pone := least(resto, falta);
    if pone > 0 then
      update pedidos set pagos = coalesce(pagos,'[]'::jsonb) || jsonb_build_array(jsonb_build_object('monto', pone, 'metodo', 'transferencia', 'fecha', now(), 'origen', 'liga'))
       where id = r.id;
      resto := resto - pone;
    end if;
  end loop;
  if v_primero is null then raise exception 'No existe el folio'; end if;
  -- Si pagó de más, el sobrante queda en el último producto (se ve como pagado de más)
  if resto > 0 then
    update pedidos set pagos = coalesce(pagos,'[]'::jsonb) || jsonb_build_array(jsonb_build_object('monto', resto, 'metodo', 'transferencia', 'fecha', now(), 'origen', 'liga'))
     where id = v_ultimo;
  end if;
  update transferencias set pedido_id = v_primero where id = p_transferencia;
  return v_primero;
end $$;

create or replace function compras_con_sello(p_cliente bigint)
returns table (tipo text, referencia bigint, fecha date, monto numeric)
language sql stable security definer set search_path = public as $$
  with cfg as (select * from fidelidad_config where id = 1),
  ids as (select unnest(clientes_de_la_persona(p_cliente)) as id),
  tel as (select tel10(telefono) as t from clientes where id = p_cliente),
  peds as (
    select coalesce(p.folio, -p.id) as folio, p.created_at,
      coalesce(p.precio, 0) - coalesce(p.descuento_entrega, 0) as cobrar,
      pedido_domicilio(p) as domicilio,
      coalesce(p.anticipo, 0) + coalesce(p.pago_entrega, 0)
        + (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x) as pagado
    from pedidos p
    where p.cliente_id in (select id from ids) or (tel10(p.telefono) is not null and tel10(p.telefono) = (select t from tel))
  ),
  por_folio as (
    select folio, min(created_at)::date as fecha, sum(cobrar) as monto, sum(pagado) as pagado, sum(domicilio) as domicilio from peds group by folio
  )
  select 'pedido', folio, fecha, monto from por_folio, cfg
    where pagado >= monto + domicilio - 0.01 and monto >= cfg.monto_minimo and fecha >= cfg.desde
  union all
  select 'mostrador', v.id, v.fecha, greatest(coalesce(v.monto_local, 0) - coalesce(v.descuento, 0), 0)
    from ventas v, cfg
    where v.cliente_id in (select id from ids) and v.fecha >= cfg.desde
      and greatest(coalesce(v.monto_local, 0) - coalesce(v.descuento, 0), 0) >= cfg.monto_minimo
  order by 3;
$$;

create or replace function mi_cuenta() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cliente clientes; v_ids bigint[];
begin
  select * into v_cliente from clientes where user_id = auth.uid();
  if v_cliente.id is null then raise exception 'Cuenta no encontrada'; end if;
  v_ids := clientes_de_la_persona(v_cliente.id);
  return jsonb_build_object(
    'nombre', trim(coalesce(v_cliente.nombre, '') || ' ' || coalesce(v_cliente.apellido, '')),
    'numero', v_cliente.numero,
    'nombre_pila', v_cliente.nombre, 'apellido', v_cliente.apellido,
    'direccion', jsonb_build_object('calle', v_cliente.calle, 'numero_exterior', v_cliente.numero_exterior, 'numero_interior', v_cliente.numero_interior,
      'colonia', v_cliente.colonia, 'codigo_postal', v_cliente.codigo_postal, 'ciudad', v_cliente.ciudad, 'referencias', v_cliente.referencias),
    'tarjeta', tarjeta_de(v_cliente.id),
    'pedidos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'folio', p.folio, 'categoria', p.categoria, 'tamano_o_sabor', p.tamano_o_sabor, 'sabor', p.sabor,
        'fecha_entrega', p.fecha_entrega, 'entrega', p.entrega, 'precio', p.precio, 'domicilio', pedido_domicilio(p),
        'pagado', coalesce(p.anticipo, 0) + coalesce(p.pago_entrega, 0) + coalesce(p.descuento_entrega, 0)
          + (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x),
        'entregado', coalesce(p.entregado, false)) order by p.fecha_entrega desc), '[]'::jsonb)
      from pedidos p
      where p.cliente_id = any(v_ids) or (tel10(p.telefono) is not null and tel10(p.telefono) = tel10(v_cliente.telefono))
    ),
    'compras_mostrador', (
      select coalesce(jsonb_agg(jsonb_build_object('folio', v.id, 'fecha', v.fecha, 'total', v.total) order by v.fecha desc), '[]'::jsonb)
      from ventas v where v.cliente_id = any(v_ids)
    )
  );
end $$;

-- 6) El cliente corrige su nombre y su dirección base desde "Mi cuenta"
create or replace function mi_cuenta_guardar(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  select id into v_id from clientes where user_id = auth.uid();
  if v_id is null then raise exception 'Cuenta no encontrada'; end if;
  if nullif(trim(coalesce(p->>'nombre', '')), '') is null then raise exception 'Escribe tu nombre'; end if;
  update clientes set
    nombre = left(trim(p->>'nombre'), 80),
    apellido = left(nullif(trim(coalesce(p->>'apellido', '')), ''), 80),
    calle = left(nullif(trim(coalesce(p->>'calle', '')), ''), 120),
    numero_exterior = left(nullif(trim(coalesce(p->>'numero_exterior', '')), ''), 20),
    numero_interior = left(nullif(trim(coalesce(p->>'numero_interior', '')), ''), 20),
    colonia = left(nullif(trim(coalesce(p->>'colonia', '')), ''), 120),
    codigo_postal = left(nullif(trim(coalesce(p->>'codigo_postal', '')), ''), 10),
    ciudad = left(nullif(trim(coalesce(p->>'ciudad', '')), ''), 80),
    referencias = left(nullif(trim(coalesce(p->>'referencias', '')), ''), 300)
  where id = v_id;
end $$;
revoke execute on function mi_cuenta_guardar(jsonb) from public, anon;
grant execute on function mi_cuenta_guardar(jsonb) to authenticated;

drop function if exists pedidos_pagos_por_entrega(timestamptz, timestamptz);
create or replace function pedidos_pagos_por_entrega(desde timestamptz, hasta timestamptz)
returns table (id bigint, fecha_entrega timestamptz, created_at timestamptz, precio numeric, anticipo numeric, metodo_pago text,
               pagos jsonb, pago_entrega numeric, metodo_entrega text, descuento_entrega numeric, entregado boolean, entregado_at timestamptz,
               domicilio_costo numeric, domicilio_estado text)
language plpgsql security definer set search_path = public as $$
declare v_rol text;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol = 'repartidor' then raise exception 'Sin permiso'; end if;
  if hasta - desde > (case when v_rol = 'director' then interval '400 days' else interval '2 days' end) then
    raise exception 'Rango no permitido';
  end if;
  return query
    select p.id, p.fecha_entrega, p.created_at, p.precio, p.anticipo, p.metodo_pago,
           coalesce(p.pagos, '[]'::jsonb), p.pago_entrega, p.metodo_entrega, p.descuento_entrega, p.entregado, p.entregado_at,
           coalesce(p.domicilio_costo, 0), coalesce(p.domicilio_estado, 'pendiente')
    from pedidos p
    where p.fecha_entrega >= desde and p.fecha_entrega < hasta;
end $$;
revoke execute on function pedidos_pagos_por_entrega(timestamptz, timestamptz) from public, anon;
grant execute on function pedidos_pagos_por_entrega(timestamptz, timestamptz) to authenticated;

notify pgrst, 'reload schema';
