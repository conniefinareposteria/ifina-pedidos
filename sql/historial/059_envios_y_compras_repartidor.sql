-- 059: Perfil "Envíos" (repartidor): seguimiento del envío y compras (mandados).
--  · Envío de cada pedido a domicilio: por recoger → en camino (ya lo recogió) → entregado. El cliente lo ve en "Mi cuenta".
--  · Compras: la directora manda una lista a Envíos; él compra por tienda, sube la foto del ticket,
--    pone el total del ticket y lo que cobra por el mandado. La directora marca cuándo ya se le pagó.
-- Se puede correr más de una vez.

-- 1) Envío
alter table pedidos add column if not exists envio_estado text;
alter table pedidos add column if not exists envio_recogido_at timestamptz;
alter table pedidos add column if not exists envio_entregado_at timestamptz;
do $$ begin
  alter table pedidos add constraint pedidos_envio_estado_chk check (envio_estado is null or envio_estado in ('por_recoger','en_camino','entregado'));
exception when duplicate_object then null; end $$;

drop function if exists domicilios_lista(date, date);
create or replace function domicilios_lista(desde date, hasta date)
returns table (id bigint, folio bigint, fecha_entrega timestamptz, nombre_cliente text, telefono text, recibe_nombre text, recibe_telefono text,
  direccion text, direccion_detalle jsonb, categoria text, tamano_o_sabor text, sabor text, notas text, total_pedido numeric, falta numeric,
  domicilio_costo numeric, domicilio_quien text, domicilio_estado text, domicilio_pagado_at timestamptz, domicilio_pagado_a text, entregado boolean,
  envio_estado text, envio_recogido_at timestamptz, envio_entregado_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_rol text;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  if hasta - desde > 400 then raise exception 'Rango no permitido'; end if;
  return query
    select p.id, p.folio, p.fecha_entrega, p.nombre_cliente, p.telefono, p.recibe_nombre, p.recibe_telefono,
           p.direccion, p.direccion_detalle, p.categoria, p.tamano_o_sabor, p.sabor, p.notas,
           coalesce(p.precio, 0) + pedido_domicilio(p),
           greatest(0, coalesce(p.precio, 0) + pedido_domicilio(p) - coalesce(p.anticipo, 0) - coalesce(p.pago_entrega, 0) - coalesce(p.descuento_entrega, 0)
             - (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x)),
           coalesce(p.domicilio_costo, 0), p.domicilio_quien, coalesce(p.domicilio_estado, 'pendiente'), p.domicilio_pagado_at, p.domicilio_pagado_a,
           coalesce(p.entregado, false),
           case when coalesce(p.entregado, false) then 'entregado' else coalesce(p.envio_estado, 'por_recoger') end, p.envio_recogido_at, p.envio_entregado_at
    from pedidos p
    where p.entrega = 'domicilio'
      and p.fecha_entrega >= (desde::timestamp at time zone 'America/Mazatlan')
      and p.fecha_entrega < ((hasta + 1)::timestamp at time zone 'America/Mazatlan')
    order by p.fecha_entrega;
end $$;
revoke execute on function domicilios_lista(date, date) from public, anon;
grant execute on function domicilios_lista(date, date) to authenticated;

-- Avanzar el envío. Al entregarlo, si el pedido ya está pagado completo, queda como entregado también en el sistema.
create or replace function envio_marcar(p_ids bigint[], p_estado text) returns integer
language plpgsql security definer set search_path = public as $$
declare v_rol text; n integer;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null or v_rol not in ('director','repartidor') then raise exception 'Sin permiso'; end if;
  if p_estado not in ('por_recoger','en_camino','entregado') then raise exception 'Estado inválido'; end if;
  update pedidos p set
    envio_estado = p_estado,
    envio_recogido_at = case when p_estado = 'por_recoger' then null else coalesce(p.envio_recogido_at, now()) end,
    envio_entregado_at = case when p_estado = 'entregado' then now() else null end,
    entregado = case when p_estado = 'entregado'
      and coalesce(p.precio, 0) - coalesce(p.anticipo, 0) - coalesce(p.pago_entrega, 0) - coalesce(p.descuento_entrega, 0)
        - (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x) <= 0.009
      then true else p.entregado end,
    entregado_at = case when p_estado = 'entregado' and not coalesce(p.entregado, false)
      and coalesce(p.precio, 0) - coalesce(p.anticipo, 0) - coalesce(p.pago_entrega, 0) - coalesce(p.descuento_entrega, 0)
        - (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x) <= 0.009
      then now() else p.entregado_at end
  where p.id = any(p_ids) and p.entrega = 'domicilio';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function envio_marcar(bigint[], text) from public, anon;
grant execute on function envio_marcar(bigint[], text) to authenticated;

-- "Mi cuenta": el cliente ve cómo va su envío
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
        'entregado', coalesce(p.entregado, false),
        'envio_estado', case when p.entrega <> 'domicilio' then null when coalesce(p.entregado, false) then 'entregado' else coalesce(p.envio_estado, 'por_recoger') end
        ) order by p.fecha_entrega desc), '[]'::jsonb)
      from pedidos p
      where p.cliente_id = any(v_ids) or (tel10(p.telefono) is not null and tel10(p.telefono) = tel10(v_cliente.telefono))
    ),
    'compras_mostrador', (
      select coalesce(jsonb_agg(jsonb_build_object('folio', v.id, 'fecha', v.fecha, 'total', v.total) order by v.fecha desc), '[]'::jsonb)
      from ventas v where v.cliente_id = any(v_ids)
    )
  );
end $$;

-- 2) Compras que hace Envíos
alter table compras_listas add column if not exists para_repartidor boolean not null default false;
alter table compras_listas add column if not exists enviada_at timestamptz;
alter table compras_listas add column if not exists ticket_total numeric;
alter table compras_listas add column if not exists mandado_costo numeric;
alter table compras_listas add column if not exists fotos text[];
alter table compras_listas add column if not exists terminada_por uuid;
alter table compras_listas add column if not exists pagado_at timestamptz;

-- Envíos ve y usa solo las listas que se le mandaron
drop policy if exists "compras listas repartidor ver" on compras_listas;
create policy "compras listas repartidor ver" on compras_listas for select to authenticated using (para_repartidor and es_repartidor());
drop policy if exists "compras listas repartidor ruta" on compras_listas;
create policy "compras listas repartidor ruta" on compras_listas for update to authenticated
  using (para_repartidor and not cerrada and es_repartidor()) with check (para_repartidor and es_repartidor());
drop policy if exists "compras lista items repartidor" on compras_lista_items;
create policy "compras lista items repartidor" on compras_lista_items for select to authenticated
  using (es_repartidor() and exists (select 1 from compras_listas l where l.id = lista_id and l.para_repartidor));
drop policy if exists "compras movimientos repartidor" on compras_movimientos;
create policy "compras movimientos repartidor" on compras_movimientos for all to authenticated
  using (es_repartidor() and exists (select 1 from compras_listas l where l.id = lista_id and l.para_repartidor))
  with check (es_repartidor() and exists (select 1 from compras_listas l where l.id = lista_id and l.para_repartidor and not l.cerrada));
drop policy if exists "compras catalogo repartidor tiendas" on compras_tiendas;
create policy "compras catalogo repartidor tiendas" on compras_tiendas for select to authenticated using (es_repartidor());
drop policy if exists "compras catalogo repartidor articulos" on compras_articulos;
create policy "compras catalogo repartidor articulos" on compras_articulos for select to authenticated using (es_repartidor());
drop policy if exists "compras catalogo repartidor presentaciones" on compras_presentaciones;
create policy "compras catalogo repartidor presentaciones" on compras_presentaciones for select to authenticated using (es_repartidor());
drop policy if exists "compras catalogo repartidor equivalencias" on compras_equivalencias;
create policy "compras catalogo repartidor equivalencias" on compras_equivalencias for select to authenticated using (es_repartidor());
drop policy if exists "insumos repartidor ver" on insumos;
create policy "insumos repartidor ver" on insumos for select to authenticated using (es_repartidor());

-- Fotos de los tickets: Envíos sube a tickets/envios/...
drop policy if exists "tickets subir repartidor" on storage.objects;
create policy "tickets subir repartidor" on storage.objects for insert to authenticated
  with check (bucket_id = 'tickets' and name like 'envios/%' and es_repartidor());
drop policy if exists "tickets ver repartidor" on storage.objects;
create policy "tickets ver repartidor" on storage.objects for select to authenticated
  using (bucket_id = 'tickets' and name like 'envios/%' and es_repartidor());

-- Envíos termina la compra: total del ticket, lo que cobra por el mandado y las fotos
create or replace function compra_terminar_envios(p_id bigint, p_total numeric, p_mandado numeric, p_fotos text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (es_repartidor() or exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director')) then raise exception 'Sin permiso'; end if;
  if coalesce(p_total, 0) < 0 or coalesce(p_mandado, 0) < 0 then raise exception 'Montos inválidos'; end if;
  update compras_listas set cerrada = true, cerrada_at = now(), ticket_total = p_total, mandado_costo = coalesce(p_mandado, 0),
    fotos = coalesce(fotos, '{}') || coalesce(p_fotos, '{}'), terminada_por = auth.uid()
  where id = p_id and para_repartidor and not cerrada;
  if not found then raise exception 'Esa lista ya está cerrada o no es de Envíos.'; end if;
end $$;
revoke execute on function compra_terminar_envios(bigint, numeric, numeric, text[]) from public, anon;
grant execute on function compra_terminar_envios(bigint, numeric, numeric, text[]) to authenticated;

-- La directora marca que ya le pagó (o lo deshace)
create or replace function compra_envios_pagar(p_ids bigint[], p_pagado boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  update compras_listas set pagado_at = case when p_pagado then now() else null end where id = any(p_ids) and para_repartidor and cerrada;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function compra_envios_pagar(bigint[], boolean) from public, anon;
grant execute on function compra_envios_pagar(bigint[], boolean) to authenticated;

-- 3) Nombre de la persona (para saludarla: "Buenos días, Pedro")
alter table perfiles add column if not exists nombre text;
-- Envíos puede dar de alta una presentación nueva al comprar (ej. "bolsa de 5 kg")
drop policy if exists "compras presentaciones repartidor alta" on compras_presentaciones;
create policy "compras presentaciones repartidor alta" on compras_presentaciones for insert to authenticated with check (es_repartidor());
