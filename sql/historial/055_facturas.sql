-- 055: Facturas
-- El cliente entra a conniereposteria.com/factura con su cuenta, guarda sus datos fiscales y escoge
-- qué pedidos o compras del local quiere facturar. La directora las ve en la pestaña Facturas.
--  · Solo se puede facturar lo que es del cliente: pedidos anclados a su cuenta (o a su teléfono)
--    y tickets del local que la vendedora le asignó en el punto de venta.
--  · El pedido tiene que estar pagado completo y entregado.
--  · Solo compras de este año (el SAT pide facturar dentro del mismo ejercicio).
--  · Monto y forma de pago salen solos del pedido o ticket. El servicio a domicilio no se factura (es del repartidor).
--  · Un pedido o ticket ya solicitado no se puede volver a pedir. Si salió mal, la directora cancela la
--    solicitud y el cliente la vuelve a pedir.
-- Se puede correr más de una vez.

-- 1) Datos fiscales del cliente: {rfc, razon_social, cp, regimen, uso_cfdi, correo}
alter table clientes add column if not exists fiscal jsonb;

-- 2) Solicitudes de factura
create table if not exists facturas_solicitudes (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  cliente_id bigint references clientes(id) on delete set null,
  datos jsonb not null,           -- copia de los datos fiscales + nombre y teléfono del cliente al momento de pedirla
  conceptos jsonb not null,       -- [{tipo:'pedido'|'ticket', folio, fecha, descripcion, monto, metodo}]
  total numeric not null,
  estado text not null default 'pendiente' check (estado in ('pendiente','hecha','cancelada')),
  hecha_at timestamptz,
  hecha_por uuid,
  nota text
);
create index if not exists facturas_sol_cliente_idx on facturas_solicitudes (cliente_id);
alter table facturas_solicitudes enable row level security;
drop policy if exists "facturas ver director" on facturas_solicitudes;
create policy "facturas ver director" on facturas_solicitudes for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));

-- Qué pedido o ticket ya está en una solicitud (no se puede pedir dos veces)
create table if not exists facturas_conceptos (
  solicitud_id bigint not null references facturas_solicitudes(id) on delete cascade,
  tipo text not null check (tipo in ('pedido','ticket')),
  folio bigint not null,
  primary key (tipo, folio)
);
alter table facturas_conceptos enable row level security;   -- sin políticas: solo se usa desde las funciones

-- Correo de los contadores (para el botón "Mandar por correo")
create table if not exists facturas_config (
  id int primary key default 1 check (id = 1),
  correo_contadores text
);
insert into facturas_config (id) values (1) on conflict (id) do nothing;
alter table facturas_config enable row level security;
drop policy if exists "facturas config director" on facturas_config;
create policy "facturas config director" on facturas_config for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));

-- 3) Compras de un cliente que se pueden facturar (pedidos por folio + tickets del local)
create or replace function compras_facturables(p_cliente bigint)
returns table (tipo text, folio bigint, fecha date, descripcion text, monto numeric, metodo text, listo boolean, motivo text)
language sql stable security definer set search_path = public as $$
  with ids as (select unnest(clientes_de_la_persona(p_cliente)) as id),
  tel as (select tel10(telefono) as t from clientes where id = p_cliente),
  anio as (select extract(year from (now() at time zone 'America/Mazatlan'))::int as a),
  peds as (
    select p.* from pedidos p
    where p.folio is not null
      and (p.cliente_id in (select id from ids) or (tel10(p.telefono) is not null and tel10(p.telefono) = (select t from tel)))
      and extract(year from (coalesce(p.fecha_entrega, p.created_at) at time zone 'America/Mazatlan'))::int = (select a from anio)
  ),
  -- Lo que entró de cada pedido, por método (anticipo, cobro en el local y pagos posteriores)
  pagos_met as (
    select folio, metodo, sum(monto) as monto from (
      select folio, metodo_pago as metodo, coalesce(anticipo, 0) as monto from peds
      union all select folio, metodo_entrega, coalesce(pago_entrega, 0) from peds
      union all select p.folio, x->>'metodo', coalesce((x->>'monto')::numeric, 0)
        from peds p, jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x
    ) m where metodo is not null and monto > 0 group by folio, metodo
  ),
  por_folio as (
    select folio,
      (min(coalesce(fecha_entrega, created_at)) at time zone 'America/Mazatlan')::date as fecha,
      string_agg(case when categoria = 'pastel'
          then 'Pastel ' || coalesce(replace(tamano_o_sabor, '_', ' '), '') || coalesce(' ' || replace(sabor, '_', ' '), '')
          else case categoria when 'cupcake' then 'Cupcakes' when 'individual' then 'Cuchareables' when 'panque' then 'Panqués' else initcap(coalesce(categoria, 'Pedido')) end
            || coalesce(': ' || sabor, '') end, ' · ' order by id) as descripcion,
      sum(coalesce(precio, 0) - coalesce(descuento_entrega, 0)) as monto,
      sum(pedido_domicilio(peds.*)) as domicilio,
      sum(coalesce(anticipo, 0) + coalesce(pago_entrega, 0)
        + (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(pagos, '[]'::jsonb)) x)) as pagado,
      bool_and(coalesce(entregado, false)) as entregado
    from peds group by folio
  ),
  ticks as (
    select v.id as folio, v.fecha,
      greatest(coalesce(v.monto_local, 0) - coalesce(v.descuento, 0), 0) as monto,
      (select string_agg(coalesce(i->>'cantidad', '1') || ' ' || coalesce(i->>'nombre', i->>'clave', ''), ', ')
         from jsonb_array_elements(coalesce(v.items, '[]'::jsonb)) i
         where i->>'tipo' = 'local' and coalesce((i->>'cortesia')::boolean, false) = false and coalesce((i->>'merma')::boolean, false) = false) as descripcion,
      case when v.metodo_pago = 'mixto' and jsonb_typeof(v.pagos) = 'array' then
        (select x->>'metodo' from jsonb_array_elements(v.pagos) x order by coalesce((x->>'monto')::numeric, 0) desc limit 1)
        else v.metodo_pago end as metodo
    from ventas v
    where v.cliente_id in (select id from ids)
      and extract(year from v.fecha)::int = (select a from anio)
  )
  select 'pedido', f.folio, f.fecha, f.descripcion, f.monto,
    (select metodo from pagos_met m where m.folio = f.folio order by m.monto desc limit 1),
    (f.pagado >= f.monto + f.domicilio - 0.01 and f.entregado and f.monto > 0),
    case when f.monto <= 0 then 'Sin monto'
         when f.pagado < f.monto + f.domicilio - 0.01 then 'Falta pagar'
         when not f.entregado then 'Todavía no se entrega' end
  from por_folio f
  union all
  select 'ticket', t.folio, t.fecha, coalesce(t.descripcion, 'Compra en el local'), t.monto, t.metodo, t.monto > 0,
    case when t.monto <= 0 then 'Sin monto' end
  from ticks t
  order by 3 desc, 2 desc;
$$;
revoke execute on function compras_facturables(bigint) from public, anon, authenticated;

-- 4) Lo que ve el cliente en conniereposteria.com/factura
create or replace function mi_facturacion() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cliente clientes;
begin
  select * into v_cliente from clientes where user_id = auth.uid();
  if v_cliente.id is null then raise exception 'Cuenta no encontrada'; end if;
  return jsonb_build_object(
    'fiscal', coalesce(v_cliente.fiscal, '{}'::jsonb),
    'compras', (
      select coalesce(jsonb_agg(jsonb_build_object('tipo', c.tipo, 'folio', c.folio, 'fecha', c.fecha, 'descripcion', c.descripcion,
        'monto', c.monto, 'metodo', c.metodo, 'listo', c.listo, 'motivo', c.motivo,
        'solicitud', (select jsonb_build_object('id', s.id, 'estado', s.estado, 'fecha', s.created_at)
                      from facturas_conceptos fc join facturas_solicitudes s on s.id = fc.solicitud_id
                      where fc.tipo = c.tipo and fc.folio = c.folio))), '[]'::jsonb)
      from compras_facturables(v_cliente.id) c
    ),
    'solicitudes', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'fecha', s.created_at, 'total', s.total, 'estado', s.estado,
        'conceptos', s.conceptos, 'hecha_at', s.hecha_at) order by s.created_at desc), '[]'::jsonb)
      from facturas_solicitudes s where s.cliente_id = any(clientes_de_la_persona(v_cliente.id))
    )
  );
end $$;
revoke execute on function mi_facturacion() from public, anon;
grant execute on function mi_facturacion() to authenticated;

-- 5) El cliente guarda sus datos fiscales
create or replace function mi_fiscal_guardar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v jsonb;
begin
  select id into v_id from clientes where user_id = auth.uid();
  if v_id is null then raise exception 'Cuenta no encontrada'; end if;
  v := jsonb_build_object(
    'rfc', upper(regexp_replace(coalesce(p->>'rfc', ''), '\s', '', 'g')),
    'razon_social', upper(trim(regexp_replace(coalesce(p->>'razon_social', ''), '\s+', ' ', 'g'))),
    'cp', regexp_replace(coalesce(p->>'cp', ''), '\D', '', 'g'),
    'regimen', trim(coalesce(p->>'regimen', '')),
    'uso_cfdi', trim(coalesce(p->>'uso_cfdi', '')),
    'correo', lower(trim(coalesce(p->>'correo', ''))));
  if v->>'rfc' !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' then raise exception 'El RFC no es válido. Revisa que tenga 12 o 13 caracteres.'; end if;
  if length(v->>'razon_social') < 3 then raise exception 'Escribe tu nombre o razón social.'; end if;
  if v->>'cp' !~ '^[0-9]{5}$' then raise exception 'El código postal debe tener 5 números.'; end if;
  if v->>'regimen' !~ '^[0-9]{3}$' then raise exception 'Escoge tu régimen fiscal.'; end if;
  if v->>'uso_cfdi' !~ '^[A-Z][0-9]{2}$' then raise exception 'Escoge el uso de la factura.'; end if;
  if v->>'correo' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido para mandarte la factura.'; end if;
  if length(v::text) > 2000 then raise exception 'Los datos son demasiado largos.'; end if;
  update clientes set fiscal = v where id = v_id;
  return v;
end $$;
revoke execute on function mi_fiscal_guardar(jsonb) from public, anon;
grant execute on function mi_fiscal_guardar(jsonb) to authenticated;

-- 6) El cliente solicita la factura de lo que escogió: [{tipo, folio}]
create or replace function solicitar_factura(p_items jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_cliente clientes; v_conceptos jsonb := '[]'::jsonb; v_total numeric := 0; v_id bigint; it jsonb; c record;
begin
  select * into v_cliente from clientes where user_id = auth.uid();
  if v_cliente.id is null then raise exception 'Cuenta no encontrada'; end if;
  if coalesce(v_cliente.fiscal->>'rfc', '') = '' then raise exception 'Primero guarda tus datos para factura.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Escoge al menos una compra.'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'Son demasiadas compras para una sola factura.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into c from compras_facturables(v_cliente.id) f where f.tipo = it->>'tipo' and f.folio = (it->>'folio')::bigint;
    if c.folio is null then raise exception 'Una de las compras no es de tu cuenta.'; end if;
    if not c.listo then raise exception '%: %', case when c.tipo = 'pedido' then 'El pedido P-' else 'El ticket L-' end || c.folio, coalesce(c.motivo, 'no se puede facturar todavía'); end if;
    if exists (select 1 from facturas_conceptos fc where fc.tipo = c.tipo and fc.folio = c.folio) then
      raise exception '% ya tiene factura solicitada.', case when c.tipo = 'pedido' then 'El pedido P-' else 'El ticket L-' end || c.folio;
    end if;
    v_conceptos := v_conceptos || jsonb_build_object('tipo', c.tipo, 'folio', c.folio, 'fecha', c.fecha,
      'descripcion', c.descripcion, 'monto', c.monto, 'metodo', c.metodo);
    v_total := v_total + c.monto;
  end loop;
  insert into facturas_solicitudes (cliente_id, datos, conceptos, total)
  values (v_cliente.id,
    v_cliente.fiscal || jsonb_build_object('cliente', trim(coalesce(v_cliente.nombre, '') || ' ' || coalesce(v_cliente.apellido, '')),
      'telefono', v_cliente.telefono, 'numero', v_cliente.numero),
    v_conceptos, v_total)
  returning id into v_id;
  insert into facturas_conceptos (solicitud_id, tipo, folio)
    select v_id, x->>'tipo', (x->>'folio')::bigint from jsonb_array_elements(v_conceptos) x;
  return v_id;
exception when unique_violation then
  raise exception 'Una de esas compras ya tiene factura solicitada.';
end $$;
revoke execute on function solicitar_factura(jsonb) from public, anon;
grant execute on function solicitar_factura(jsonb) to authenticated;

-- 7) La directora marca la solicitud: hecha, pendiente otra vez, o cancelada (libera los folios para pedirla de nuevo)
create or replace function factura_marcar(p_id bigint, p_estado text, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  if p_estado not in ('pendiente','hecha','cancelada') then raise exception 'Estado no válido'; end if;
  if exists (select 1 from facturas_solicitudes where id = p_id and estado = 'cancelada') then raise exception 'Esa solicitud ya está cancelada.'; end if;
  update facturas_solicitudes set estado = p_estado,
    hecha_at = case when p_estado = 'hecha' then now() else null end,
    hecha_por = case when p_estado = 'hecha' then auth.uid() else null end,
    nota = coalesce(p_nota, nota)
  where id = p_id;
  if p_estado = 'cancelada' then delete from facturas_conceptos where solicitud_id = p_id; end if;
end $$;
revoke execute on function factura_marcar(bigint, text, text) from public, anon;
grant execute on function factura_marcar(bigint, text, text) to authenticated;
