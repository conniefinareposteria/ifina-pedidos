-- =====================================================================================
-- 047: Cuentas de clientes + tarjeta de sellos  (Connie Repostería Fina)
-- Se puede correr más de una vez sin riesgo.
--
-- 1. SEGURIDAD: los clientes van a tener sesión, así que todo lo que estaba abierto a "cualquiera con sesión"
--    se cierra al personal (quien tiene renglón en perfiles: director, colaborador, produccion...).
--    Los clientes NO tienen perfil: no pueden entrar al sistema ni leer tablas; solo ven lo suyo con mi_cuenta().
-- 2. CUENTAS: clientes.user_id liga al cliente con su usuario. El alta la hace la función bright-task con una
--    liga de acceso (clientes_acceso) que se manda por WhatsApp; ahí el cliente crea su contraseña.
-- 3. VENTAS DE MOSTRADOR: ventas.cliente_id (opcional) para sumar la compra a su historial y su tarjeta.
-- 4. TARJETA DE SELLOS: reglas en fidelidad_config (se cambian aquí, no en el código); los sellos se CALCULAN
--    de las compras (nada que capturar a mano); canjes en sellos_canjes.
--    Cuenta como compra: un pedido (por folio) PAGADO COMPLETO, o una venta de mostrador, de monto_minimo o más,
--    desde la fecha "desde".
-- =====================================================================================

-- ---------- 1. Seguridad ----------
create or replace function es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid());
$$;
grant execute on function es_personal() to authenticated;

drop policy if exists "clientes ver" on clientes;
create policy "clientes ver" on clientes for select to authenticated using (es_personal());
drop policy if exists "clientes insertar" on clientes;
create policy "clientes insertar" on clientes for insert to authenticated with check (es_personal());

drop policy if exists "pedidos insertar" on pedidos;
create policy "pedidos insertar" on pedidos for insert to authenticated with check (es_personal());

drop policy if exists "cierres_dia acceso" on cierres_dia;
create policy "cierres_dia acceso" on cierres_dia for all to authenticated using (es_personal()) with check (es_personal());

drop policy if exists "ventas ver" on ventas;
create policy "ventas ver" on ventas for select to authenticated using (es_personal());

-- ---------- 2. Cuentas de clientes ----------
-- Teléfono normalizado: los últimos 10 dígitos
create or replace function tel10(t text) returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 10), '');
$$;

alter table clientes add column if not exists user_id uuid unique references auth.users(id) on delete set null;
create index if not exists clientes_tel10_idx on clientes (tel10(telefono));
create index if not exists pedidos_tel10_idx on pedidos (tel10(telefono));

-- Ligas de acceso (una por envío; sirven 7 días y una sola vez)
create table if not exists clientes_acceso (
  token text primary key,
  cliente_id bigint not null references clientes(id) on delete cascade,
  creado_por uuid default auth.uid(),
  created_at timestamptz default now(),
  expira timestamptz not null default now() + interval '7 days',
  usado_at timestamptz
);
alter table clientes_acceso enable row level security;
drop policy if exists "acceso personal" on clientes_acceso;
create policy "acceso personal" on clientes_acceso for all to authenticated using (es_personal()) with check (es_personal());

-- ---------- 3. Ventas de mostrador con cliente ----------
alter table ventas add column if not exists cliente_id bigint references clientes(id) on delete set null;
create index if not exists ventas_cliente_idx on ventas (cliente_id);

create or replace function venta_asignar_cliente(p_venta bigint, p_cliente bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  update ventas set cliente_id = p_cliente where id = p_venta;
end $$;
grant execute on function venta_asignar_cliente(bigint, bigint) to authenticated;

-- ---------- 4. Tarjeta de sellos ----------
create table if not exists fidelidad_config (
  id int primary key default 1 check (id = 1),
  activo boolean not null default true,
  monto_minimo numeric not null default 250,
  sellos_premio int not null default 10,
  premio text not null default 'Un regalo de la casa',
  desde date not null default current_date      -- solo cuentan compras desde esta fecha
);
insert into fidelidad_config (id) values (1) on conflict (id) do nothing;
alter table fidelidad_config enable row level security;
drop policy if exists "fidelidad ver" on fidelidad_config;
create policy "fidelidad ver" on fidelidad_config for select to anon, authenticated using (true);
drop policy if exists "fidelidad editar director" on fidelidad_config;
create policy "fidelidad editar director" on fidelidad_config for update to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));

create table if not exists sellos_canjes (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  cliente_id bigint not null references clientes(id) on delete cascade,
  sellos int not null,
  entregado_por uuid default auth.uid(),
  nota text
);
alter table sellos_canjes enable row level security;
drop policy if exists "canjes personal" on sellos_canjes;
create policy "canjes personal" on sellos_canjes for select to authenticated using (es_personal());
-- (los canjes se registran solo con canjear_premio, que revisa que sí alcancen los sellos)

-- Todos los registros de la misma persona (mismo teléfono = misma persona, aunque haya duplicados en clientes)
create or replace function clientes_de_la_persona(p_cliente bigint) returns bigint[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(c2.id), array[p_cliente])
  from clientes c1 join clientes c2 on c2.id = c1.id or (tel10(c1.telefono) is not null and tel10(c2.telefono) = tel10(c1.telefono))
  where c1.id = p_cliente;
$$;

-- Compras de la persona que cuentan para sellos (pedidos pagados completos por folio + ventas de mostrador)
create or replace function compras_con_sello(p_cliente bigint)
returns table (tipo text, referencia bigint, fecha date, monto numeric)
language sql stable security definer set search_path = public as $$
  with cfg as (select * from fidelidad_config where id = 1),
  ids as (select unnest(clientes_de_la_persona(p_cliente)) as id),
  tel as (select tel10(telefono) as t from clientes where id = p_cliente),
  peds as (
    select coalesce(p.folio, -p.id) as folio, p.created_at,
      coalesce(p.precio, 0) - coalesce(p.descuento_entrega, 0) as cobrar,
      coalesce(p.anticipo, 0) + coalesce(p.pago_entrega, 0)
        + (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x) as pagado
    from pedidos p
    where p.cliente_id in (select id from ids) or (tel10(p.telefono) is not null and tel10(p.telefono) = (select t from tel))
  ),
  por_folio as (
    select folio, min(created_at)::date as fecha, sum(cobrar) as monto, sum(pagado) as pagado from peds group by folio
  )
  select 'pedido', folio, fecha, monto from por_folio, cfg
    where pagado >= monto - 0.01 and monto >= cfg.monto_minimo and fecha >= cfg.desde
  union all
  select 'mostrador', v.id, v.fecha, greatest(coalesce(v.monto_local, 0) - coalesce(v.descuento, 0), 0)
    from ventas v, cfg
    where v.cliente_id in (select id from ids) and v.fecha >= cfg.desde
      and greatest(coalesce(v.monto_local, 0) - coalesce(v.descuento, 0), 0) >= cfg.monto_minimo
  order by 3;
$$;

-- Resumen de la tarjeta (interna)
create or replace function tarjeta_de(p_cliente bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  with cfg as (select * from fidelidad_config where id = 1),
  ids as (select unnest(clientes_de_la_persona(p_cliente)) as id),
  c as (select count(*)::int as n from compras_con_sello(p_cliente)),
  k as (select coalesce(sum(sellos), 0)::int as usados from sellos_canjes where cliente_id in (select id from ids))
  select jsonb_build_object(
    'activo', cfg.activo, 'meta', cfg.sellos_premio, 'premio', cfg.premio, 'monto_minimo', cfg.monto_minimo,
    'sellos_totales', c.n, 'sellos_usados', k.usados, 'sellos', greatest(c.n - k.usados, 0),
    'listo', cfg.activo and (c.n - k.usados) >= cfg.sellos_premio)
  from cfg, c, k;
$$;

-- Para el sistema (personal): ver la tarjeta de un cliente
create or replace function tarjeta_cliente(p_cliente bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  return tarjeta_de(p_cliente) || jsonb_build_object('compras', (select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from compras_con_sello(p_cliente) x));
end $$;
grant execute on function tarjeta_cliente(bigint) to authenticated;

-- Para el sistema (personal): entregar el regalo (descuenta los sellos de la meta)
create or replace function canjear_premio(p_cliente bigint, p_nota text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t jsonb;
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  perform pg_advisory_xact_lock(p_cliente);
  t := tarjeta_de(p_cliente);
  if not (t->>'listo')::boolean then raise exception 'Todavía no completa los sellos (% de %)', t->>'sellos', t->>'meta'; end if;
  insert into sellos_canjes (cliente_id, sellos, nota) values (p_cliente, (t->>'meta')::int, p_nota);
  return tarjeta_de(p_cliente);
end $$;
grant execute on function canjear_premio(bigint, text) to authenticated;

-- ---------- 5. Para el cliente: su cuenta (solo lo suyo) ----------
create or replace function mi_cuenta() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cliente clientes; v_ids bigint[];
begin
  select * into v_cliente from clientes where user_id = auth.uid();
  if v_cliente.id is null then raise exception 'Cuenta no encontrada'; end if;
  v_ids := clientes_de_la_persona(v_cliente.id);
  return jsonb_build_object(
    'nombre', trim(coalesce(v_cliente.nombre, '') || ' ' || coalesce(v_cliente.apellido, '')),
    'tarjeta', tarjeta_de(v_cliente.id),
    'pedidos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'folio', p.folio, 'categoria', p.categoria, 'tamano_o_sabor', p.tamano_o_sabor, 'sabor', p.sabor,
        'fecha_entrega', p.fecha_entrega, 'entrega', p.entrega, 'precio', p.precio,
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
revoke execute on function mi_cuenta() from anon;
grant execute on function mi_cuenta() to authenticated;

-- Las funciones internas no se llaman directo desde la página
revoke execute on function clientes_de_la_persona(bigint) from anon, authenticated, public;
revoke execute on function compras_con_sello(bigint) from anon, authenticated, public;
revoke execute on function tarjeta_de(bigint) from anon, authenticated, public;
