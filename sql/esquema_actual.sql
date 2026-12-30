-- =====================================================================
-- Connie Repostería Fina — ESQUEMA ACTUAL DE LA BASE DE DATOS (referencia)
-- =====================================================================
-- Qué es: la "foto" de cómo está la base de datos hoy, juntando en orden todo lo que
-- se ha corrido desde sql/historial/. Sirve para saber qué tablas, columnas, permisos
-- y funciones existen sin tener que leer todos los archivos.
--
-- NO hay que correrlo en la base actual: ya está aplicado. Está escrito para que, si
-- algún día se necesita armar la base desde cero (otro proyecto de Supabase, un segundo
-- local, pruebas), sí se pueda correr completo sin errores.
--
-- Cómo se mantiene: cada cambio nuevo va en un archivo numerado en sql/ (ver sql/README.md)
-- y además se actualiza este archivo para que siempre refleje el estado real.
-- Última actualización: 2026-10-28. Verificado: armar la base desde cero con este archivo da el mismo
-- resultado (tablas, columnas, permisos y funciones) que correr todo sql/historial/ en orden.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1) PERFILES Y ROLES
-- ---------------------------------------------------------------------
-- director = directora (ve y edita todo) · colaborador = tablet del local · produccion = solo ver
create table if not exists perfiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rol text not null default 'colaborador'
);
alter table perfiles drop constraint if exists rol_valido;
alter table perfiles add constraint rol_valido check (rol in ('director','colaborador','produccion'));
alter table perfiles enable row level security;
drop policy if exists "ver propio perfil" on perfiles;
create policy "ver propio perfil" on perfiles for select to authenticated using (auth.uid() = user_id);
-- Los usuarios se crean en Authentication → Users y su rol se da así (ejemplo):
-- insert into perfiles (user_id, rol) select id, 'colaborador' from auth.users where email = 'correo@conniereposteria.com'
-- on conflict (user_id) do update set rol = excluded.rol;


-- ---------------------------------------------------------------------
-- 2) CATÁLOGOS (precios y productos: se cambian aquí, nunca en el código)
-- ---------------------------------------------------------------------
create table if not exists tamanos_pastel (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  tamano text not null,
  precio numeric not null default 0
);
alter table tamanos_pastel add column if not exists personas int;          -- para la página pública

create table if not exists sabores_pasteles (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null                                                       -- ej. white_velvet, cc_frutos_rojos
);
alter table sabores_pasteles add column if not exists incluye_corona boolean default false;
alter table sabores_pasteles add column if not exists foto_url text;
alter table sabores_pasteles add column if not exists descripcion text;

create table if not exists sabores_cupcakes (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null
);
alter table sabores_cupcakes add column if not exists foto_url text;

-- Cuchareables / individuales. Incluye un renglón "cupcake" = precio unitario del cupcake.
create table if not exists individuales (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null,
  precio numeric not null default 0
);
alter table individuales add column if not exists foto_url text;

create table if not exists panques (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  precio numeric not null
);
alter table panques add column if not exists foto_url text;

create table if not exists coronas (
  id bigint generated always as identity primary key,
  tipo text not null,      -- 'ambar' o 'color'
  tamano text not null,    -- 'mini' o 'normal'
  precio numeric not null,
  unique (tipo, tamano)
);

create table if not exists decoraciones (            -- lista "Hazlo especial" de la página pública
  id bigint generated always as identity primary key,
  nombre text not null unique,
  precio numeric,                                  -- vacío = "Cotizar"
  orden int default 99,
  foto_url text
);

-- Los catálogos los puede LEER cualquiera (también la página pública sin sesión). Nadie los escribe desde el sistema.
alter table tamanos_pastel   enable row level security;
alter table sabores_pasteles enable row level security;
alter table sabores_cupcakes enable row level security;
alter table individuales     enable row level security;
alter table panques          enable row level security;
alter table coronas          enable row level security;
alter table decoraciones     enable row level security;
drop policy if exists "publico lee tamanos"      on tamanos_pastel;
drop policy if exists "publico lee sabores_p"    on sabores_pasteles;
drop policy if exists "publico lee sabores_c"    on sabores_cupcakes;
drop policy if exists "publico lee individuales" on individuales;
drop policy if exists "publico lee panques"      on panques;
drop policy if exists "publico lee coronas"      on coronas;
drop policy if exists "publico lee decoraciones" on decoraciones;
create policy "publico lee tamanos"      on tamanos_pastel   for select to anon, authenticated using (true);
create policy "publico lee sabores_p"    on sabores_pasteles for select to anon, authenticated using (true);
create policy "publico lee sabores_c"    on sabores_cupcakes for select to anon, authenticated using (true);
create policy "publico lee individuales" on individuales     for select to anon, authenticated using (true);
create policy "publico lee panques"      on panques          for select to anon, authenticated using (true);
create policy "publico lee coronas"      on coronas          for select to anon, authenticated using (true);
create policy "publico lee decoraciones" on decoraciones     for select to anon, authenticated using (true);
-- (En la base actual también existen políticas viejas de solo lectura para usuarios con sesión:
--  "catalogo lectura tamanos/sabores_p/sabores_c/individuales/panques/coronas". Son redundantes, no estorban.)


-- ---------------------------------------------------------------------
-- 3) CLIENTES
-- ---------------------------------------------------------------------
create table if not exists clientes (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null,
  apellido text,
  telefono text,
  calle text,
  numero_exterior text,
  numero_interior text,
  colonia text,
  codigo_postal text,
  ciudad text,
  referencias text
);
alter table clientes add column if not exists apellido text;
alter table clientes enable row level security;
drop policy if exists "clientes ver" on clientes;
drop policy if exists "clientes insertar" on clientes;
drop policy if exists "clientes editar director" on clientes;
create policy "clientes ver" on clientes for select to authenticated using (true);
create policy "clientes insertar" on clientes for insert to authenticated with check (true);
create policy "clientes editar director" on clientes for update to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));


-- ---------------------------------------------------------------------
-- 4) PEDIDOS (agendados)
-- ---------------------------------------------------------------------
create table if not exists pedidos (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre_cliente text,
  telefono text,
  categoria text,                 -- pastel | cupcake | individual | panque
  tamano_o_sabor text,            -- tamaño del pastel
  sabor text,                     -- sabor del pastel, o el detalle del carrito (ej. "6 Pistache, 6 Chocolate")
  precio numeric,                 -- total del pedido
  fecha_entrega timestamptz,
  anticipo numeric,               -- lo que dejó al agendar
  metodo_pago text,               -- método del anticipo: efectivo | transferencia | tarjeta
  notas text,
  entrega text,                   -- local | casa | domicilio
  direccion text
);
alter table pedidos add column if not exists cliente_id bigint references clientes(id);
alter table pedidos add column if not exists direccion_detalle jsonb;
alter table pedidos add column if not exists recibe_nombre text;            -- quién recibe (si no es el cliente)
alter table pedidos add column if not exists recibe_telefono text;
alter table pedidos add column if not exists corona_tipo text;              -- incluida | ambar | color | (vacío = sin corona)
alter table pedidos add column if not exists corona_tamano text;            -- mini | normal
alter table pedidos add column if not exists corona_color text;
alter table pedidos add column if not exists corona_precio numeric;
alter table pedidos add column if not exists decorado boolean default false;
alter table pedidos add column if not exists decorado_descripcion text;
alter table pedidos add column if not exists pagos jsonb not null default '[]'::jsonb;   -- pagos posteriores [{monto, metodo, fecha, origen, tipo}]
alter table pedidos add column if not exists pago_entrega numeric default 0;            -- lo cobrado en el punto de venta
alter table pedidos add column if not exists metodo_entrega text;
alter table pedidos add column if not exists descuento_entrega numeric default 0;
alter table pedidos add column if not exists entregado boolean default false;
alter table pedidos add column if not exists entregado_at timestamptz;
-- Lo pagado de un pedido = anticipo + pago_entrega + descuento_entrega + suma(pagos)
-- Métodos de pago guardados: efectivo | transferencia | tarjeta | mixto (pago diferido). Los viejos 'terminal' ya se cambiaron a 'tarjeta'.

alter table pedidos enable row level security;
drop policy if exists "pedidos insertar" on pedidos;
drop policy if exists "pedidos ver director" on pedidos;
drop policy if exists "pedidos ver produccion" on pedidos;
drop policy if exists "pedidos editar director" on pedidos;
drop policy if exists "pedidos borrar director" on pedidos;
-- Cualquiera con sesión CAPTURA pedidos; solo directora y producción los VEN; solo la directora edita y borra.
-- El colaborador ve los de hoy y los busca solo a través de funciones (pedidos_entrega_hoy, buscar_pedidos_pos).
create policy "pedidos insertar" on pedidos for insert to authenticated with check (true);
create policy "pedidos ver director" on pedidos for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "pedidos ver produccion" on pedidos for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'produccion'));
create policy "pedidos editar director" on pedidos for update to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "pedidos borrar director" on pedidos for delete to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));

-- Papelera: cada pedido borrado se guarda aquí automáticamente y se puede recuperar
create table if not exists pedidos_eliminados (
  id bigint generated always as identity primary key,
  eliminado_at timestamptz default now(),
  eliminado_por uuid,
  pedido jsonb not null
);
alter table pedidos_eliminados enable row level security;
drop policy if exists "eliminados ver director" on pedidos_eliminados;
create policy "eliminados ver director" on pedidos_eliminados for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));

create or replace function guardar_pedido_eliminado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into pedidos_eliminados (eliminado_por, pedido) values (auth.uid(), to_jsonb(old));
  return old;
end $$;

drop trigger if exists trg_pedido_eliminado on pedidos;
create trigger trg_pedido_eliminado before delete on pedidos
  for each row execute function guardar_pedido_eliminado();

create or replace function recuperar_pedido(eliminado_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then
    raise exception 'Solo la directora puede recuperar pedidos';
  end if;
  select pedido into r from pedidos_eliminados where id = eliminado_id;
  if r is null then raise exception 'No se encontró el pedido eliminado'; end if;
  insert into pedidos overriding system value
    select * from jsonb_populate_record(null::pedidos, r);
  delete from pedidos_eliminados where id = eliminado_id;
end $$;
revoke execute on function recuperar_pedido(bigint) from public, anon;
grant execute on function recuperar_pedido(bigint) to authenticated;


-- ---------------------------------------------------------------------
-- 5) SOLICITUDES (pedidos que llegan desde la página pública)
-- ---------------------------------------------------------------------
create table if not exists solicitudes (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null check (char_length(nombre) <= 80),
  telefono text not null check (char_length(telefono) <= 20),
  fecha_deseada date,
  entrega text,
  direccion text check (char_length(direccion) <= 300),
  comentarios text check (char_length(comentarios) <= 500),
  items jsonb not null,
  total numeric,
  estado text not null default 'nueva'
);
alter table solicitudes enable row level security;
drop policy if exists "publico crea solicitudes"   on solicitudes;
drop policy if exists "director ve solicitudes"    on solicitudes;
drop policy if exists "director edita solicitudes" on solicitudes;
create policy "publico crea solicitudes" on solicitudes for insert to anon, authenticated with check (estado = 'nueva');
create policy "director ve solicitudes" on solicitudes for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "director edita solicitudes" on solicitudes for update to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));


-- ---------------------------------------------------------------------
-- 6) PRODUCTOS DEL DÍA (inventario y corte de caja, un renglón por día)
-- ---------------------------------------------------------------------
create table if not exists cierres_dia (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  fecha date not null unique,
  abierto_por uuid references auth.users(id),
  cupcakes jsonb default '{}'::jsonb,       -- {"Limón": {exis, in, vendidos, cierre, merma, cortesia}}
  individuales jsonb default '{}'::jsonb,   -- cuchareables, mismo formato
  pasteles jsonb default '{}'::jsonb,       -- {"White velvet": {mini:{...}, chico:{...}}}
  corte_caja jsonb default '{}'::jsonb,     -- version 2: denominaciones, ventas por método, fondo, gastos, anticipos
  cupcakes_listo boolean default false,
  individuales_listo boolean default false,
  pasteles_listo boolean default false,
  caja_listo boolean default false,
  cerrado boolean default false,
  cerrado_at timestamptz
);
alter table cierres_dia add column if not exists panques jsonb default '{}'::jsonb;
alter table cierres_dia add column if not exists panques_listo boolean default false;
alter table cierres_dia add column if not exists coronas jsonb default '{}'::jsonb;   -- {"Mini": {...}, "Normal": {...}}
alter table cierres_dia add column if not exists coronas_listo boolean default false;
alter table cierres_dia enable row level security;
drop policy if exists "cierres_dia acceso" on cierres_dia;
create policy "cierres_dia acceso" on cierres_dia for all to authenticated using (true) with check (true);

-- Metas de producción: fila por día (2 = martes … 6 = sábado) y fila 7 = metas generales (coronas)
create table if not exists metas_produccion (
  dia int primary key,
  pasteles jsonb not null default '{}'::jsonb,
  cupcakes jsonb not null default '{}'::jsonb,
  updated_at timestamptz default now()
);
alter table metas_produccion add column if not exists coronas jsonb not null default '{}'::jsonb;
alter table metas_produccion drop constraint if exists metas_produccion_dia_check;
alter table metas_produccion add constraint metas_produccion_dia_check check (dia between 0 and 7);
alter table metas_produccion enable row level security;
drop policy if exists "metas ver" on metas_produccion;
drop policy if exists "metas crear director" on metas_produccion;
drop policy if exists "metas editar director" on metas_produccion;
create policy "metas ver" on metas_produccion for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid()));
create policy "metas crear director" on metas_produccion for insert to authenticated with check (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "metas editar director" on metas_produccion for update to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));


-- ---------------------------------------------------------------------
-- 7) VENTAS DEL PUNTO DE VENTA (un renglón por ticket / folio)
-- ---------------------------------------------------------------------
create table if not exists ventas (
  id bigint generated always as identity primary key,       -- = folio del ticket
  created_at timestamptz default now(),
  fecha date not null,
  vendedor uuid default auth.uid(),
  items jsonb not null,           -- [{tipo:'local', cat, clave, tam, nombre, precio, cantidad, cortesia?, merma?} | {tipo:'pedido', pedido_id, cobrado, anticipo, entregar}]
  subtotal numeric not null default 0,
  descuento numeric not null default 0,
  total numeric not null default 0,
  monto_local numeric not null default 0,
  monto_pedidos numeric not null default 0,
  metodo_pago text
);
alter table ventas add column if not exists pagos jsonb;                       -- pago diferido: [{metodo, monto}]
alter table ventas add column if not exists editado_at timestamptz;
alter table ventas add column if not exists ediciones jsonb default '[]'::jsonb;  -- cómo estaba el ticket antes de cada edición
alter table ventas drop constraint if exists ventas_metodo_pago_check;
alter table ventas add constraint ventas_metodo_pago_check
  check (metodo_pago in ('efectivo','transferencia','tarjeta','terminal','mixto'));
alter table ventas enable row level security;
drop policy if exists "ventas ver" on ventas;
create policy "ventas ver" on ventas for select to authenticated using (true);
-- No hay insert/update directos: las ventas solo se crean con registrar_venta y se editan con editar_venta.


-- ---------------------------------------------------------------------
-- 8) FUNCIONES (todas revisan que quien llama tenga perfil)
-- ---------------------------------------------------------------------
create or replace function pedidos_entrega_hoy(desde timestamptz, hasta timestamptz)
returns setof pedidos language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then
    raise exception 'Sin permiso';
  end if;
  if hasta - desde > interval '2 days' then
    raise exception 'Rango no permitido';
  end if;
  return query
    select * from pedidos
    where fecha_entrega >= desde and fecha_entrega < hasta
      and coalesce(entrega, 'recoger') in ('recoger', 'local')
    order by fecha_entrega;
end $$;
revoke execute on function pedidos_entrega_hoy(timestamptz, timestamptz) from public, anon;
grant execute on function pedidos_entrega_hoy(timestamptz, timestamptz) to authenticated;

create or replace function buscar_pedidos_pos(q text)
returns setof pedidos language plpgsql security definer set search_path = public as $$
declare t text := '%' || replace(replace(trim(coalesce(q,'')), '%', ''), '_', '') || '%';
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then raise exception 'Sin permiso'; end if;
  if length(trim(coalesce(q,''))) < 2 then return; end if;
  return query
    select * from pedidos
    where coalesce(entregado, false) = false
      and (nombre_cliente ilike t or telefono ilike t)
    order by fecha_entrega
    limit 30;
end $$;
revoke execute on function buscar_pedidos_pos(text) from public, anon;
grant execute on function buscar_pedidos_pos(text) to authenticated;

create or replace function anticipos_del_dia(desde timestamptz, hasta timestamptz)
returns table (metodo text, monto numeric) language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then raise exception 'Sin permiso'; end if;
  if hasta - desde > interval '2 days' then raise exception 'Rango no permitido'; end if;
  return query
    select p.metodo_pago, sum(coalesce(p.anticipo,0))
    from pedidos p
    where p.created_at >= desde and p.created_at < hasta and coalesce(p.anticipo,0) > 0
    group by p.metodo_pago;
end $$;
revoke execute on function anticipos_del_dia(timestamptz, timestamptz) from public, anon;
grant execute on function anticipos_del_dia(timestamptz, timestamptz) to authenticated;

-- Cobrar en el punto de venta (local, pedidos, anticipos, merma, cortesía, pago diferido)
drop function if exists registrar_venta(date, jsonb, numeric, numeric, numeric, numeric, text);
create or replace function registrar_venta(
  p_fecha date, p_items jsonb, p_subtotal numeric, p_descuento numeric,
  p_total numeric, p_monto_local numeric, p_metodo text, p_pagos jsonb default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  it jsonb; v_id bigint; v_ped pedidos%rowtype; v_cobrado numeric; v_falta numeric; v_entregar boolean; v_pagos numeric; v_anticipo boolean;
  v_suma numeric;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then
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
        v_falta := greatest(0, coalesce(v_ped.precio,0) - coalesce(v_ped.anticipo,0)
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
revoke execute on function registrar_venta(date, jsonb, numeric, numeric, numeric, numeric, text, jsonb) from public, anon;
grant execute on function registrar_venta(date, jsonb, numeric, numeric, numeric, numeric, text, jsonb) to authenticated;

-- Editar un ticket de hoy (devolución o cambio) con el mismo folio
create or replace function editar_venta(
  p_id bigint, p_items jsonb, p_subtotal numeric, p_descuento numeric,
  p_total numeric, p_monto_local numeric, p_metodo text)
returns bigint language plpgsql security definer set search_path = public as $$
declare v ventas%rowtype;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then
    raise exception 'Sin permiso';
  end if;
  select * into v from ventas where id = p_id for update;
  if not found then raise exception 'El ticket ya no existe'; end if;
  if v.fecha <> (now() at time zone 'America/Mazatlan')::date then
    raise exception 'Solo se pueden editar tickets de hoy';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(v.items, '[]'::jsonb)) x
             where coalesce(x->>'tipo', '') <> 'local' or coalesce((x->>'merma')::boolean, false)) then
    raise exception 'Este ticket tiene pedidos o merma y no se puede editar aquí';
  end if;
  if jsonb_typeof(p_items) <> 'array' then raise exception 'Productos no válidos'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x
             where coalesce(x->>'tipo', '') <> 'local' or coalesce((x->>'merma')::boolean, false)) then
    raise exception 'Al editar solo se pueden poner productos del local';
  end if;
  if p_total > 0 and p_metodo is null then
    raise exception 'Falta el método de pago';
  end if;
  update ventas set
    ediciones = coalesce(ediciones, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'fecha', now(), 'por', auth.uid(), 'items', v.items, 'subtotal', v.subtotal,
      'descuento', v.descuento, 'total', v.total, 'metodo_pago', v.metodo_pago)),
    editado_at = now(),
    items = p_items,
    subtotal = p_subtotal,
    descuento = p_descuento,
    total = p_total,
    monto_local = p_monto_local,
    monto_pedidos = p_total - p_monto_local,
    metodo_pago = case when p_total > 0 then p_metodo else null end
  where id = p_id;
  return p_id;
end $$;
revoke execute on function editar_venta(bigint, jsonb, numeric, numeric, numeric, numeric, text) from public, anon;
grant execute on function editar_venta(bigint, jsonb, numeric, numeric, numeric, numeric, text) to authenticated;

-- Botón Editar de pedidos en el punto de venta
create or replace function pos_cambiar_entrega(p_id bigint, p_entrega text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then raise exception 'Sin permiso'; end if;
  if p_entrega not in ('domicilio', 'local') then raise exception 'Tipo de entrega no válido'; end if;
  update pedidos set entrega = p_entrega where id = p_id;
end $$;
revoke execute on function pos_cambiar_entrega(bigint, text) from public, anon;
grant execute on function pos_cambiar_entrega(bigint, text) to authenticated;

create or replace function pos_reabrir_pedido(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then raise exception 'Sin permiso'; end if;
  update pedidos set entregado = false, entregado_at = null where id = p_id;
end $$;
revoke execute on function pos_reabrir_pedido(bigint) from public, anon;
grant execute on function pos_reabrir_pedido(bigint) to authenticated;

-- ===== 020 Fotos del catálogo (tabla fotos_catalogo + carpeta "catalogo") =====
--
-- Cada producto puede tener varias fotos. La primera (orden más bajo) es la principal.
-- Se guardan dos archivos por foto en el almacenamiento de Supabase (carpeta pública "catalogo"):
--   · la original, tal cual se tomó (respaldo, sin perder calidad)
--   · una copia en alta calidad para la página (hasta 2400 px, carga más rápido)

-- 1) Lista de fotos
create table if not exists fotos_catalogo (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  tabla text not null,             -- regla fotos_catalogo_tabla_check abajo (021)
  producto text not null,          -- el "nombre" del producto en su tabla (ej. white_velvet)
  orden int not null default 0,    -- la más baja es la principal
  ruta text not null,              -- archivo para la página
  url text not null,
  ruta_original text,              -- archivo original
  url_original text
);
create index if not exists fotos_catalogo_producto on fotos_catalogo (tabla, producto, orden);

alter table fotos_catalogo enable row level security;
drop policy if exists "fotos ver publico" on fotos_catalogo;
drop policy if exists "fotos crear director" on fotos_catalogo;
drop policy if exists "fotos editar director" on fotos_catalogo;
drop policy if exists "fotos borrar director" on fotos_catalogo;
-- Cualquiera las ve (la página pública); solo la directora sube, ordena y borra
create policy "fotos ver publico" on fotos_catalogo for select to anon, authenticated using (true);
create policy "fotos crear director" on fotos_catalogo for insert to authenticated with check (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "fotos editar director" on fotos_catalogo for update to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "fotos borrar director" on fotos_catalogo for delete to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));

-- 2) Carpeta pública "catalogo" en el almacenamiento (solo imágenes, máximo 25 MB por archivo)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalogo', 'catalogo', true, 26214400, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "catalogo ver director" on storage.objects;
drop policy if exists "catalogo subir director" on storage.objects;
drop policy if exists "catalogo cambiar director" on storage.objects;
drop policy if exists "catalogo borrar director" on storage.objects;
-- Las fotos se ven por su liga pública; subir, cambiar y borrar archivos: solo la directora
create policy "catalogo ver director" on storage.objects for select to authenticated using (
  bucket_id = 'catalogo' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));
create policy "catalogo subir director" on storage.objects for insert to authenticated with check (
  bucket_id = 'catalogo' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));
create policy "catalogo cambiar director" on storage.objects for update to authenticated using (
  bucket_id = 'catalogo' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));
create policy "catalogo borrar director" on storage.objects for delete to authenticated using (
  bucket_id = 'catalogo' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));

-- ===== 021 Fotos de la página (tabla = 'pagina': portada, visitanos, galeria_decorados) =====
alter table fotos_catalogo drop constraint if exists fotos_catalogo_tabla_check;
alter table fotos_catalogo add constraint fotos_catalogo_tabla_check
  check (tabla in ('sabores_pasteles','sabores_cupcakes','individuales','panques','decoraciones','pagina'));

-- ===== 022 Productos ocultos en la página web =====
-- Si un producto está en esta lista, no aparece en conniereposteria.com (el sistema y el punto de venta no cambian).
-- Se oculta o se vuelve a mostrar desde el sistema: Catálogo → botón "Ocultar en la página".

create table if not exists productos_ocultos (
  tabla text not null,      -- sabores_pasteles / sabores_cupcakes / individuales / panques
  producto text not null,   -- el "nombre" del producto en su tabla
  created_at timestamptz default now(),
  primary key (tabla, producto)
);

alter table productos_ocultos enable row level security;
drop policy if exists "ocultos ver publico" on productos_ocultos;
drop policy if exists "ocultos crear director" on productos_ocultos;
drop policy if exists "ocultos borrar director" on productos_ocultos;
-- Cualquiera la lee (la página pública la necesita); solo la directora oculta o vuelve a mostrar
create policy "ocultos ver publico" on productos_ocultos for select to anon, authenticated using (true);
create policy "ocultos crear director" on productos_ocultos for insert to authenticated with check (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "ocultos borrar director" on productos_ocultos for delete to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));


-- ===== 023 Catálogo: de qué está hecho, incluye corona (desde el sistema) y personas =====

-- 1) De qué está hecho cada producto (se llena desde el sistema: Catálogo)
alter table sabores_pasteles add column if not exists pan text;
alter table sabores_pasteles add column if not exists relleno text;
alter table sabores_pasteles add column if not exists betun text;
alter table sabores_cupcakes add column if not exists pan text;
alter table sabores_cupcakes add column if not exists relleno text;
alter table sabores_cupcakes add column if not exists betun text;
alter table sabores_cupcakes add column if not exists descripcion text;
alter table individuales     add column if not exists pan text;
alter table individuales     add column if not exists relleno text;
alter table individuales     add column if not exists betun text;
alter table individuales     add column if not exists descripcion text;
alter table panques          add column if not exists pan text;
alter table panques          add column if not exists relleno text;
alter table panques          add column if not exists betun text;
alter table panques          add column if not exists descripcion text;

-- 2) Guardar desde el sistema: solo la directora. Los precios NO se cambian aquí.
--    p_incluye_corona solo aplica a pasteles (en otras tablas se ignora).
create or replace function catalogo_guardar_producto(
  p_tabla text, p_nombre text, p_pan text, p_relleno text, p_betun text, p_descripcion text, p_incluye_corona boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then
    raise exception 'Solo la directora puede cambiar el catálogo';
  end if;
  if p_tabla not in ('sabores_pasteles','sabores_cupcakes','individuales','panques') then
    raise exception 'Tabla no permitida: %', p_tabla;
  end if;
  execute format('update %I set pan = $1, relleno = $2, betun = $3, descripcion = $4 where nombre = $5', p_tabla)
    using nullif(trim(p_pan),''), nullif(trim(p_relleno),''), nullif(trim(p_betun),''), nullif(trim(p_descripcion),''), p_nombre;
  if p_tabla = 'sabores_pasteles' and p_incluye_corona is not null then
    update sabores_pasteles set incluye_corona = p_incluye_corona where nombre = p_nombre;
  end if;
end $$;
revoke all on function catalogo_guardar_producto(text,text,text,text,text,text,boolean) from public, anon;
grant execute on function catalogo_guardar_producto(text,text,text,text,text,text,boolean) to authenticated;

-- 3) Pasteles que incluyen corona (los de merengue). Los demás, no. Después se controla desde Catálogo.
update sabores_pasteles
set incluye_corona = regexp_replace(lower(nombre),'[^a-z]','','g') in ('whitevelvet','bicajeta','pistache','marmoleado','zanahoria','bichocolate');

-- 4) Personas por tamaño (según la lista de precios)
update tamanos_pastel set personas = 8 where regexp_replace(lower(tamano),'[^a-z0-9]','','g') = 'mini';


-- ===== 024 Varios productos en un pedido (grupo) =====
-- Al agendar se pueden agregar varios productos; cada uno se guarda como un pedido aparte
-- y quedan ligados con el mismo "grupo" (Pedido 1 de 3, 2 de 3…).

alter table pedidos add column if not exists grupo text;          -- mismo valor en los pedidos que se agendaron juntos
alter table pedidos add column if not exists grupo_parte int;     -- 1, 2, 3…
alter table pedidos add column if not exists grupo_total int;     -- cuántos son en total
create index if not exists pedidos_grupo on pedidos (grupo) where grupo is not null;


-- ===== 026 Encuadre de fotos =====
-- Desde Catálogo → "Encuadrar" se mueve y acerca la foto dentro del recuadro de la tarjeta.
-- pos_x / pos_y: punto de la foto que queda al centro del recuadro (0 a 100). zoom: 1 = sin acercar.
-- Vacío = como se ve hoy (centrada, sin acercar).

alter table fotos_catalogo add column if not exists pos_x numeric;
alter table fotos_catalogo add column if not exists pos_y numeric;
alter table fotos_catalogo add column if not exists zoom numeric;


-- (025 solo renombró el mostachón a cc_ en los datos; no cambia la estructura)

-- ===== 027 Pasteles: doble betún (por debajo) y función de guardar con p_betun_abajo =====
-- En pasteles, "Betún" pasa a llamarse "Por encima" (se queda lo que ya tenían) y se agrega "Por debajo"
-- (ej. Bi Cajeta: por encima merengue, por debajo cajeta).

alter table sabores_pasteles add column if not exists betun_abajo text;

-- La función de guardar cambia (agrega "por debajo"): se quita la anterior para que no haya dos
drop function if exists catalogo_guardar_producto(text,text,text,text,text,text,boolean);
create or replace function catalogo_guardar_producto(
  p_tabla text, p_nombre text, p_pan text, p_relleno text, p_betun text, p_descripcion text,
  p_incluye_corona boolean default null, p_betun_abajo text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then
    raise exception 'Solo la directora puede cambiar el catálogo';
  end if;
  if p_tabla not in ('sabores_pasteles','sabores_cupcakes','individuales','panques') then
    raise exception 'Tabla no permitida: %', p_tabla;
  end if;
  execute format('update %I set pan = $1, relleno = $2, betun = $3, descripcion = $4 where nombre = $5', p_tabla)
    using nullif(trim(p_pan),''), nullif(trim(p_relleno),''), nullif(trim(p_betun),''), nullif(trim(p_descripcion),''), p_nombre;
  if p_tabla = 'sabores_pasteles' then
    update sabores_pasteles set betun_abajo = nullif(trim(p_betun_abajo),'') where nombre = p_nombre;
    if p_incluye_corona is not null then
      update sabores_pasteles set incluye_corona = p_incluye_corona where nombre = p_nombre;
    end if;
  end if;
end $$;
revoke all on function catalogo_guardar_producto(text,text,text,text,text,text,boolean,text) from public, anon;
grant execute on function catalogo_guardar_producto(text,text,text,text,text,text,boolean,text) to authenticated;


-- ===== 028 Relleno a elegir (relleno_opciones) y función de guardar con p_relleno_opciones =====
-- Si un pastel tiene opciones de relleno, en la página el cliente elige una.

alter table sabores_pasteles add column if not exists relleno_opciones jsonb;   -- ["Mermelada de fresa","Cajeta"]

-- La función de guardar agrega las opciones de relleno: se quita la anterior para que no haya dos
drop function if exists catalogo_guardar_producto(text,text,text,text,text,text,boolean,text);
create or replace function catalogo_guardar_producto(
  p_tabla text, p_nombre text, p_pan text, p_relleno text, p_betun text, p_descripcion text,
  p_incluye_corona boolean default null, p_betun_abajo text default null, p_relleno_opciones jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then
    raise exception 'Solo la directora puede cambiar el catálogo';
  end if;
  if p_tabla not in ('sabores_pasteles','sabores_cupcakes','individuales','panques') then
    raise exception 'Tabla no permitida: %', p_tabla;
  end if;
  execute format('update %I set pan = $1, relleno = $2, betun = $3, descripcion = $4 where nombre = $5', p_tabla)
    using nullif(trim(p_pan),''), nullif(trim(p_relleno),''), nullif(trim(p_betun),''), nullif(trim(p_descripcion),''), p_nombre;
  if p_tabla = 'sabores_pasteles' then
    update sabores_pasteles set betun_abajo = nullif(trim(p_betun_abajo),''),
      relleno_opciones = case when jsonb_typeof(p_relleno_opciones) = 'array' and jsonb_array_length(p_relleno_opciones) >= 2 then p_relleno_opciones else null end
    where nombre = p_nombre;
    if p_incluye_corona is not null then
      update sabores_pasteles set incluye_corona = p_incluye_corona where nombre = p_nombre;
    end if;
  end if;
end $$;
revoke all on function catalogo_guardar_producto(text,text,text,text,text,text,boolean,text,jsonb) from public, anon;
grant execute on function catalogo_guardar_producto(text,text,text,text,text,text,boolean,text,jsonb) to authenticated;


-- ===== 029_textos_pagina =====

create table if not exists textos_pagina (
  clave text primary key,     -- bienvenida_titulo, bienvenida_texto, visitanos_direccion, visitanos_detalle
  texto text,
  updated_at timestamptz default now()
);

alter table textos_pagina enable row level security;
drop policy if exists "textos ver publico" on textos_pagina;
drop policy if exists "textos crear director" on textos_pagina;
drop policy if exists "textos editar director" on textos_pagina;
-- Cualquiera los lee (la página pública); solo la directora los escribe
create policy "textos ver publico" on textos_pagina for select to anon, authenticated using (true);
create policy "textos crear director" on textos_pagina for insert to authenticated with check (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));
create policy "textos editar director" on textos_pagina for update to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'director'));


-- ===== 030_existencias_local =====
-- El punto de venta guarda aquí lo disponible cada vez que se actualiza (abrir, vender, merma, cortesía).
-- La página lo muestra solo para consultar. No guarda precios ni dinero.

create table if not exists existencias_local (
  id int primary key default 1 check (id = 1),   -- un solo renglón
  datos jsonb,
  updated_at timestamptz default now()
);

alter table existencias_local enable row level security;
drop policy if exists "existencias ver publico" on existencias_local;
drop policy if exists "existencias crear personal" on existencias_local;
drop policy if exists "existencias editar personal" on existencias_local;
create policy "existencias ver publico" on existencias_local for select to anon, authenticated using (true);
create policy "existencias crear personal" on existencias_local for insert to authenticated with check (exists (select 1 from perfiles where user_id = auth.uid()));
create policy "existencias editar personal" on existencias_local for update to authenticated using (exists (select 1 from perfiles where user_id = auth.uid()));


-- ===== 031 Finanzas: insumos e historial de precios =====
-- Cada insumo guarda su presentación de compra (ej. 1000 g por $45). Cada vez que se crea o cambia
-- la cantidad o el precio, se guarda una línea en el historial (para ver cómo suben los precios).
-- Más adelante: tickets de compra, recetas, costos por pastel y estado de resultados.

create table if not exists insumos (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  nombre text not null unique,
  unidad text not null default 'g' check (unidad in ('g','ml','pza')),
  cantidad numeric check (cantidad is null or cantidad > 0),   -- cuánto trae la presentación
  precio numeric check (precio is null or precio >= 0)         -- lo que cuesta esa presentación
);

create table if not exists insumos_historial (
  id bigint generated always as identity primary key,
  insumo_id bigint not null references insumos(id) on delete cascade,
  fecha timestamptz default now(),
  cantidad numeric,
  unidad text,
  precio numeric,
  origen text default 'manual'      -- manual / ticket (más adelante)
);
create index if not exists insumos_historial_insumo on insumos_historial (insumo_id, fecha);

-- Historial automático
-- (security definer: el historial no se escribe directo desde la página, solo por aquí)
create or replace function insumos_guardar_historial() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.cantidad is distinct from old.cantidad or new.precio is distinct from old.precio or new.unidad is distinct from old.unidad then
    insert into insumos_historial (insumo_id, cantidad, unidad, precio) values (new.id, new.cantidad, new.unidad, new.precio);
  end if;
  return new;
end $$;
drop trigger if exists insumos_historial_trg on insumos;
create trigger insumos_historial_trg after insert or update on insumos for each row execute function insumos_guardar_historial();

-- Solo la directora ve y cambia todo lo de finanzas
alter table insumos enable row level security;
alter table insumos_historial enable row level security;
drop policy if exists "insumos directora" on insumos;
drop policy if exists "insumos historial directora" on insumos_historial;
create policy "insumos directora" on insumos for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "insumos historial directora" on insumos_historial for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));


-- ===== 032 Finanzas: tipo (insumo/material), unidad kg, historial solo con datos completos =====

alter table insumos add column if not exists tipo text not null default 'insumo';
alter table insumos drop constraint if exists insumos_tipo_check;
alter table insumos add constraint insumos_tipo_check check (tipo in ('insumo','material'));

-- Unidades: g, kg, ml, piezas
alter table insumos drop constraint if exists insumos_unidad_check;
alter table insumos add constraint insumos_unidad_check check (unidad in ('g','kg','ml','pza'));

-- El historial solo guarda precios completos (cantidad y precio llenos), no los pasos a medias al escribir
create or replace function insumos_guardar_historial() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cantidad is not null and new.precio is not null
     and (tg_op = 'INSERT' or new.cantidad is distinct from old.cantidad or new.precio is distinct from old.precio or new.unidad is distinct from old.unidad) then
    insert into insumos_historial (insumo_id, cantidad, unidad, precio) values (new.id, new.cantidad, new.unidad, new.precio);
  end if;
  return new;
end $$;



-- ===== 033 Finanzas: costeo (merma, categoría y premanejados en insumos; recetas, partes, costos fijos y ajustes). Los datos iniciales del Excel están en sql/historial/033 =====

-- ===== 1) Insumos: merma, categoría y "sale de" =====
alter table insumos add column if not exists merma numeric not null default 0;
alter table insumos drop constraint if exists insumos_merma_check;
alter table insumos add constraint insumos_merma_check check (merma >= 0 and merma < 1);
alter table insumos add column if not exists categoria text;
alter table insumos add column if not exists base_id bigint references insumos(id) on delete restrict;
update insumos set categoria = case when tipo = 'material' then 'Empaque' else 'Ingrediente' end where categoria is null;

-- ===== 2) Tablas nuevas =====
create table if not exists fin_recetas (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  tipo text not null check (tipo in ('subreceta','producto')),
  nombre text not null,
  tamano text not null default '',          -- productos: mini / chico / mediano / grande / plancha
  categoria text,                           -- subrecetas: Pan, Mezcla, Relleno, Cubierta, Decoración, Corona · productos: Pastel, Cheesecake, Rollo…
  rendimiento numeric check (rendimiento is null or rendimiento > 0),   -- subrecetas: cuánto rinde el lote
  unidad text not null default 'g' check (unidad in ('g','pza')),
  merma numeric not null default 0 check (merma >= 0 and merma < 1),
  precio_venta numeric check (precio_venta is null or precio_venta >= 0),
  orden int not null default 0,
  unique (tipo, nombre, tamano)
);
create table if not exists fin_receta_partes (
  id bigint generated always as identity primary key,
  receta_id bigint not null references fin_recetas(id) on delete cascade,
  insumo_id bigint references insumos(id) on delete restrict,
  subreceta_id bigint references fin_recetas(id) on delete restrict,
  cantidad numeric check (cantidad is null or cantidad >= 0),
  orden int not null default 0,
  check (num_nonnulls(insumo_id, subreceta_id) = 1),
  check (subreceta_id is distinct from receta_id)
);
create index if not exists fin_receta_partes_receta on fin_receta_partes (receta_id, orden);
create table if not exists fin_costos_fijos (
  id bigint generated always as identity primary key,
  concepto text not null,
  detalle text,
  cantidad numeric,
  costo_mensual numeric,
  prestacion numeric not null default 0,     -- % extra (prestaciones de empleados), 0.25 = 25%
  orden int not null default 0
);
create table if not exists fin_config (
  clave text primary key,
  valor jsonb not null
);

alter table fin_recetas enable row level security;
alter table fin_receta_partes enable row level security;
alter table fin_costos_fijos enable row level security;
alter table fin_config enable row level security;
drop policy if exists "fin_recetas directora" on fin_recetas;
drop policy if exists "fin_receta_partes directora" on fin_receta_partes;
drop policy if exists "fin_costos_fijos directora" on fin_costos_fijos;
drop policy if exists "fin_config directora" on fin_config;
create policy "fin_recetas directora" on fin_recetas for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "fin_receta_partes directora" on fin_receta_partes for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "fin_costos_fijos directora" on fin_costos_fijos for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "fin_config directora" on fin_config for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));



-- ===== 034 Finanzas: precio de venta ligado al catálogo =====

alter table fin_recetas add column if not exists precio_catalogo text;   -- ej. tamanos_pastel:chico, individuales:galletas_coco, panques:panque_platano


-- ===== 035 Finanzas: lo que rinde una subreceta en gramos se calcula (suma de lo que entra × (1 − merma)); rendimiento solo para piezas =====
-- (solo ajustó datos: merma de cada subreceta y rendimiento = null en las de gramos)

-- ===== 036 Finanzas: orden manual de insumos y empaques =====

alter table insumos add column if not exists orden int not null default 0;


-- ===== 037 Venta del día: pagos de cada pedido por fecha de entrega (corte, Historial, Resumen) =====

create or replace function pedidos_pagos_por_entrega(desde timestamptz, hasta timestamptz)
returns table (id bigint, fecha_entrega timestamptz, created_at timestamptz, precio numeric, anticipo numeric, metodo_pago text,
               pagos jsonb, pago_entrega numeric, metodo_entrega text, descuento_entrega numeric, entregado boolean, entregado_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare v_rol text;
begin
  select rol into v_rol from perfiles where user_id = auth.uid();
  if v_rol is null then raise exception 'Sin permiso'; end if;
  if hasta - desde > (case when v_rol = 'director' then interval '400 days' else interval '2 days' end) then
    raise exception 'Rango no permitido';
  end if;
  return query
    select p.id, p.fecha_entrega, p.created_at, p.precio, p.anticipo, p.metodo_pago,
           coalesce(p.pagos, '[]'::jsonb), p.pago_entrega, p.metodo_entrega, p.descuento_entrega, p.entregado, p.entregado_at
    from pedidos p
    where p.fecha_entrega >= desde and p.fecha_entrega < hasta;
end $$;
revoke execute on function pedidos_pagos_por_entrega(timestamptz, timestamptz) from public, anon;
grant execute on function pedidos_pagos_por_entrega(timestamptz, timestamptz) to authenticated;

-- 038: dirección por campos en los pedidos de la página
alter table solicitudes add column if not exists direccion_detalle jsonb;

-- ===== 039 Folios (P- pedidos; L- = id de ventas) =====
-- 039: Folios de pedidos (P-1, P-2, …). Los del local (L-) son el número de ticket que ya existe.
-- Un folio por pedido: si un pedido lleva varios productos (mismo "grupo"), todos comparten el folio.
-- Los pedidos de la página reciben su folio al mandarse, y al aceptarlos se queda el mismo.
-- Se puede correr más de una vez sin riesgo.

create sequence if not exists folio_pedidos_seq;
alter table pedidos     add column if not exists folio bigint;
alter table solicitudes add column if not exists folio bigint;
create index if not exists pedidos_folio_idx on pedidos (folio);

-- Folio a los pedidos que ya existen, en el orden en que se capturaron
with g as (
  select coalesce(grupo, 'id' || id) as k, min(created_at) as c, min(id) as mid
  from pedidos where folio is null group by 1
), n as (
  select k, row_number() over (order by c, mid) + coalesce((select max(folio) from pedidos), 0) as f from g
)
update pedidos p set folio = n.f from n
where p.folio is null and coalesce(p.grupo, 'id' || p.id) = n.k;

-- El contador sigue después del folio más alto
select setval('folio_pedidos_seq', m, true)
from (select greatest(coalesce((select max(folio) from pedidos), 0), coalesce((select max(folio) from solicitudes), 0)) as m) x
where m > 0;

-- Pedidos de la página que siguen por confirmar
update solicitudes set folio = nextval('folio_pedidos_seq') where folio is null and estado = 'nueva';

-- Todo pedido nuevo sin folio recibe uno (si es de un grupo que ya tiene folio, usa ese)
create or replace function pedidos_poner_folio() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.folio is null and new.grupo is not null then
    select folio into new.folio from pedidos where grupo = new.grupo and folio is not null limit 1;
  end if;
  if new.folio is null then new.folio := nextval('folio_pedidos_seq'); end if;
  return new;
end $$;
drop trigger if exists pedidos_folio on pedidos;
create trigger pedidos_folio before insert on pedidos for each row execute function pedidos_poner_folio();

-- El sistema pide el folio antes de guardar (para imprimirlo en el comprobante)
create or replace function folio_nuevo_pedido() returns bigint
language sql security definer set search_path = public as $$ select nextval('folio_pedidos_seq') $$;
revoke execute on function folio_nuevo_pedido() from public, anon;
grant execute on function folio_nuevo_pedido() to authenticated;

-- La página manda el pedido por aquí y recibe su folio
create or replace function crear_solicitud(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if jsonb_typeof(p->'items') <> 'array' or jsonb_array_length(p->'items') = 0 then
    raise exception 'El pedido no tiene productos';
  end if;
  if jsonb_array_length(p->'items') > 60 then raise exception 'Demasiados productos'; end if;
  insert into solicitudes (nombre, telefono, fecha_deseada, entrega, direccion, direccion_detalle, comentarios, items, total, folio)
  values (p->>'nombre', p->>'telefono', nullif(p->>'fecha_deseada', '')::date, p->>'entrega', p->>'direccion',
          nullif(p->'direccion_detalle', 'null'::jsonb), p->>'comentarios', p->'items', nullif(p->>'total', '')::numeric,
          nextval('folio_pedidos_seq'))
  returning folio into v;
  return v;
end $$;
revoke execute on function crear_solicitud(jsonb) from public;
grant execute on function crear_solicitud(jsonb) to anon, authenticated;


-- ===== 041_transferencias.sql =====
-- 041: Transferencias validadas con Banxico (CEP)
-- Cada comprobante que se sube queda aquí con lo que leyó la IA y lo que contestó Banxico.
-- Solo la función "validar-transferencia" escribe (con llave de servicio); en el sistema se puede leer y ligar al pedido o venta.
-- Se puede correr más de una vez sin riesgo.

create table if not exists transferencias (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  subido_por uuid default auth.uid(),
  clave_rastreo text,              -- o referencia, tal como viene en el comprobante
  fecha date,                      -- fecha del comprobante
  banco_emisor text,               -- clave Banxico (ej. 40012 = BBVA)
  banco_emisor_nombre text,
  monto numeric,
  ordenante text,                  -- quién pagó (según Banxico, o según el comprobante si no se pudo validar)
  concepto text,
  estado text not null default 'pendiente',
     -- liquidada (sí llegó) | no_encontrada (Banxico aún no la tiene o no existe) | manual (revisar a mano) | otra_cuenta (no es a tu cuenta)
  detalle text,                    -- explicación corta para mostrar
  revisado_at timestamptz,         -- última consulta a Banxico
  pedido_id bigint,
  venta_id bigint,
  lectura jsonb                    -- lo que leyó la IA del comprobante (para revisar sin volver a pagar la lectura)
);
create index if not exists transferencias_clave_idx on transferencias (clave_rastreo);
create index if not exists transferencias_pedido_idx on transferencias (pedido_id);
create index if not exists transferencias_venta_idx on transferencias (venta_id);

alter table transferencias enable row level security;
drop policy if exists "transferencias ver" on transferencias;
create policy "transferencias ver" on transferencias for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol in ('director','colaborador'))
);

-- Ligar una transferencia ya validada al pedido (por id o por folio P-) o a la venta (folio L-) que se acaba de guardar
drop function if exists vincular_transferencia(bigint, bigint, bigint);
create or replace function vincular_transferencia(p_id bigint, p_pedido_id bigint default null, p_venta_id bigint default null, p_folio bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_pedido bigint := p_pedido_id;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')) then
    raise exception 'Sin permiso';
  end if;
  if v_pedido is null and p_folio is not null then
    select min(id) into v_pedido from pedidos where folio = p_folio;
  end if;
  update transferencias
     set pedido_id = coalesce(v_pedido, pedido_id),
         venta_id  = coalesce(p_venta_id, venta_id)
   where id = p_id;
end $$;
revoke execute on function vincular_transferencia(bigint, bigint, bigint, bigint) from public, anon;
grant execute on function vincular_transferencia(bigint, bigint, bigint, bigint) to authenticated;


-- ===== 042_compras.sql =====
-- ===== 042 Compras: inventario, lista de compras por tienda y lo que se compró =====
-- Toma como base los insumos de Finanzas (tabla insumos). Solo la directora ve y usa Compras.
-- Se puede volver a correr sin riesgo.

-- Tiendas o proveedores
create table if not exists compras_tiendas (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null unique,
  orden int not null default 0
);

-- Cómo se compra cada insumo: en qué se cuenta, cuánto trae, cuántos quiero tener y en qué tiendas
create table if not exists compras_articulos (
  insumo_id bigint primary key references insumos(id) on delete cascade,
  activo boolean not null default false,                         -- sale en el inventario (lo compro seguido)
  unidad_conteo text,                                            -- ej. costal, caja, cartera
  contenido numeric check (contenido is null or contenido > 0),  -- cuánto trae, en g / ml / piezas
  objetivo numeric check (objetivo is null or objetivo >= 0),    -- cuántas quiero tener
  tiendas bigint[] not null default '{}'                         -- tiendas donde lo compro
);

-- Otras presentaciones de un mismo insumo (ej. Lechera: caja de 48 latas, bolsa de 900 g, bolsa de 11 kg)
create table if not exists compras_presentaciones (
  id bigint generated always as identity primary key,
  insumo_id bigint not null references insumos(id) on delete cascade,
  nombre text not null,
  contenido numeric not null check (contenido > 0),              -- g / ml / piezas
  unique (insumo_id, nombre)
);

-- Cada vez que se cuenta el inventario se abre una lista; se cierra al terminar de comprar
create table if not exists compras_listas (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  fecha date not null default current_date,
  creada_por uuid default auth.uid() references auth.users(id),
  ruta bigint[] not null default '{}',                           -- tiendas del día, en orden
  cerrada boolean not null default false,
  cerrada_at timestamptz
);

-- Lo que se contó y lo que hay que comprar (en la unidad de conteo)
create table if not exists compras_lista_items (
  id bigint generated always as identity primary key,
  lista_id bigint not null references compras_listas(id) on delete cascade,
  insumo_id bigint not null references insumos(id) on delete cascade,
  tengo numeric check (tengo is null or tengo >= 0),
  comprar numeric check (comprar is null or comprar >= 0),
  unique (lista_id, insumo_id)
);

-- Lo que pasó en cada tienda: se compró (con presentación, cantidad y precio) o no había
create table if not exists compras_movimientos (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  lista_id bigint not null references compras_listas(id) on delete cascade,
  insumo_id bigint not null references insumos(id) on delete cascade,
  tienda_id bigint references compras_tiendas(id) on delete set null,
  estado text not null check (estado in ('comprado','no_habia')),
  presentacion text,
  contenido numeric check (contenido is null or contenido > 0),  -- g / ml / piezas de la presentación
  cantidad numeric check (cantidad is null or cantidad > 0),     -- cuántas presentaciones
  precio numeric check (precio is null or precio >= 0)           -- precio de UNA presentación
);
create index if not exists compras_movimientos_insumo on compras_movimientos (insumo_id, created_at);
create index if not exists compras_movimientos_lista on compras_movimientos (lista_id);

-- Solo la directora
alter table compras_tiendas enable row level security;
alter table compras_articulos enable row level security;
alter table compras_presentaciones enable row level security;
alter table compras_listas enable row level security;
alter table compras_lista_items enable row level security;
alter table compras_movimientos enable row level security;
drop policy if exists "compras tiendas directora" on compras_tiendas;
drop policy if exists "compras articulos directora" on compras_articulos;
drop policy if exists "compras presentaciones directora" on compras_presentaciones;
drop policy if exists "compras listas directora" on compras_listas;
drop policy if exists "compras lista items directora" on compras_lista_items;
drop policy if exists "compras movimientos directora" on compras_movimientos;
create policy "compras tiendas directora" on compras_tiendas for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras articulos directora" on compras_articulos for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras presentaciones directora" on compras_presentaciones for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras listas directora" on compras_listas for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras lista items directora" on compras_lista_items for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras movimientos directora" on compras_movimientos for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));


-- ===== 043_tickets_compra.sql =====
-- ===== 043 Compras: tickets de compra (gastos) leídos con IA =====
-- Cada ticket se guarda con su foto, tienda, fecha, folio, forma de pago y total (es el registro de gastos).
-- Cada producto del ticket se liga a un insumo de Finanzas con lo que trae cada pieza, para tener
-- el historial de precios por mes. El sistema se acuerda de qué insumo es cada descripción del ticket.
-- Solo la directora. Se puede volver a correr sin riesgo.

create table if not exists compras_tickets (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  subido_por uuid default auth.uid() references auth.users(id),
  tienda_id bigint references compras_tiendas(id) on delete set null,
  tienda_nombre text,                      -- como viene en el ticket (por si la tienda se borra)
  fecha date not null,
  hora text,
  folio text,
  forma_pago text,
  total numeric not null check (total >= 0),
  foto text,                               -- ruta en el almacenamiento "tickets"
  lectura jsonb                            -- lo que leyó la IA, tal cual
);
create index if not exists compras_tickets_fecha on compras_tickets (fecha);

create table if not exists compras_ticket_items (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references compras_tickets(id) on delete cascade,
  fecha date not null,                     -- la del ticket (para el historial de precios)
  descripcion text,
  cantidad numeric check (cantidad is null or cantidad > 0),
  importe numeric check (importe is null or importe >= 0),
  insumo_id bigint references insumos(id) on delete set null,     -- vacío = no es insumo
  contenido numeric check (contenido is null or contenido > 0)     -- lo que trae cada pieza, en g / ml / piezas
);
create index if not exists compras_ticket_items_insumo on compras_ticket_items (insumo_id, fecha);
create index if not exists compras_ticket_items_ticket on compras_ticket_items (ticket_id);

-- Memoria: "LECHERA 48/375GR" = Lechera, trae 18,000 g
create table if not exists compras_equivalencias (
  id bigint generated always as identity primary key,
  clave text not null unique,              -- descripción del ticket, normalizada
  insumo_id bigint references insumos(id) on delete cascade,      -- vacío = no es insumo
  contenido numeric check (contenido is null or contenido > 0)
);

alter table compras_tickets enable row level security;
alter table compras_ticket_items enable row level security;
alter table compras_equivalencias enable row level security;
drop policy if exists "compras tickets directora" on compras_tickets;
drop policy if exists "compras ticket items directora" on compras_ticket_items;
drop policy if exists "compras equivalencias directora" on compras_equivalencias;
create policy "compras tickets directora" on compras_tickets for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras ticket items directora" on compras_ticket_items for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
create policy "compras equivalencias directora" on compras_equivalencias for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));

-- Carpeta privada "tickets" para las fotos (solo la directora las ve)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tickets', 'tickets', false, 15728640, array['image/jpeg','image/png','application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "tickets ver director" on storage.objects;
drop policy if exists "tickets subir director" on storage.objects;
drop policy if exists "tickets borrar director" on storage.objects;
create policy "tickets ver director" on storage.objects for select to authenticated using (
  bucket_id = 'tickets' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));
create policy "tickets subir director" on storage.objects for insert to authenticated with check (
  bucket_id = 'tickets' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));
create policy "tickets borrar director" on storage.objects for delete to authenticated using (
  bucket_id = 'tickets' and exists (select 1 from public.perfiles where user_id = auth.uid() and rol = 'director'));


-- ===== 044_ticket_varias_fotos.sql =====
-- ===== 044 Compras: un ticket puede tener varias fotos (ticket largo en 2 o más partes) =====
-- Se puede volver a correr sin riesgo.
alter table compras_tickets add column if not exists fotos text[] not null default '{}';
-- Los tickets que ya tenían una foto la pasan a la lista
update compras_tickets set fotos = array[foto] where foto is not null and fotos = '{}';


-- ===== 045_liga_pago.sql =====
-- ===== 045 Liga de pago por WhatsApp + una transferencia solo se usa una vez =====
-- · pago_ligas: la liga que se le manda al cliente para que suba su comprobante (una por folio).
-- · avisos: avisos dentro del sistema para quien mandó la liga (pago recibido / revisar a mano).
-- · Una transferencia (clave de rastreo) solo puede quedar ligada a UN pago, en todo el sistema.
-- Se puede volver a correr sin riesgo.

-- 1) Ligas de pago
--    tipo 'pedido': la liga de un folio (el cliente puede pagar todo o una parte).
--    tipo 'venta':  cobro en caja; el cliente paga el monto EXACTO, de hoy; la caja ve "Sí llegó" sin recargar.
create table if not exists pago_ligas (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  token text not null unique,
  tipo text not null default 'pedido' check (tipo in ('pedido','venta')),
  folio bigint,                             -- tipo pedido
  monto numeric check (monto is null or monto > 0),   -- tipo venta: lo que tiene que pagar
  detalle jsonb,                            -- tipo venta: lo que está comprando [{descripcion, precio}]
  telefono text,
  creada_por uuid default auth.uid() references auth.users(id),
  intentos int not null default 0,          -- comprobantes subidos con esta liga (tope para evitar abuso)
  activa boolean not null default true,
  estado text not null default 'pendiente' check (estado in ('pendiente','pagada','revisar')),
  transferencia_id bigint,                  -- la transferencia con la que se pagó (tipo venta)
  check (tipo <> 'pedido' or folio is not null),
  check (tipo <> 'venta' or monto is not null)
);
create index if not exists pago_ligas_folio on pago_ligas (folio);
alter table pago_ligas enable row level security;
drop policy if exists "pago ligas equipo" on pago_ligas;
create policy "pago ligas equipo" on pago_ligas for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')));

alter table transferencias add column if not exists liga_id bigint references pago_ligas(id) on delete set null;
-- A cuál de las cuentas del negocio llegó (la principal o una de CLABES_EXTRA)
alter table transferencias add column if not exists cuenta_destino text;
do $$ begin
  alter table pago_ligas add constraint pago_ligas_transferencia_fk foreign key (transferencia_id) references transferencias(id) on delete set null;
exception when duplicate_object then null; end $$;

-- 2) Avisos para quien mandó la liga
create table if not exists avisos (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  para uuid not null references auth.users(id) on delete cascade,
  tipo text not null default 'info' check (tipo in ('info','revisar')),
  texto text not null,
  folio bigint,
  transferencia_id bigint references transferencias(id) on delete set null,
  visto boolean not null default false
);
create index if not exists avisos_para on avisos (para, visto);
alter table avisos enable row level security;
drop policy if exists "avisos propios ver" on avisos;
drop policy if exists "avisos propios marcar" on avisos;
create policy "avisos propios ver" on avisos for select to authenticated using (para = auth.uid());
create policy "avisos propios marcar" on avisos for update to authenticated using (para = auth.uid()) with check (para = auth.uid());

-- 3) Una transferencia, un solo uso (candado en la base, además del aviso en pantalla)
create unique index if not exists transferencias_un_solo_uso on transferencias (clave_rastreo)
  where clave_rastreo is not null and (pedido_id is not null or venta_id is not null);

create or replace function vincular_transferencia(p_id bigint, p_pedido_id bigint default null, p_venta_id bigint default null, p_folio bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_pedido bigint := p_pedido_id; t transferencias;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')) then
    raise exception 'Sin permiso';
  end if;
  if v_pedido is null and p_folio is not null then
    select min(id) into v_pedido from pedidos where folio = p_folio;
  end if;
  select * into t from transferencias where id = p_id;
  if (t.pedido_id is not null and t.pedido_id is distinct from v_pedido) or (t.venta_id is not null and t.venta_id is distinct from p_venta_id) then
    raise exception 'Este comprobante ya se usó en otro pago';
  end if;
  update transferencias
     set pedido_id = coalesce(v_pedido, pedido_id),
         venta_id  = coalesce(p_venta_id, venta_id)
   where id = p_id;
end $$;
revoke execute on function vincular_transferencia(bigint, bigint, bigint, bigint) from public, anon;
grant execute on function vincular_transferencia(bigint, bigint, bigint, bigint) to authenticated;

-- 4) Registrar un pago de transferencia a un folio (si el folio tiene varios productos, se reparte en orden)
create or replace function registrar_pago_folio(p_folio bigint, p_monto numeric, p_transferencia bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare r record; resto numeric := p_monto; falta numeric; v_primero bigint; v_ultimo bigint; pone numeric;
begin
  if p_monto is null or p_monto <= 0 then raise exception 'Monto inválido'; end if;
  for r in select * from pedidos where folio = p_folio order by id loop
    v_primero := coalesce(v_primero, r.id); v_ultimo := r.id;
    falta := greatest(0, coalesce(r.precio,0) - coalesce(r.anticipo,0) - coalesce(r.pago_entrega,0) - coalesce(r.descuento_entrega,0)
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
revoke execute on function registrar_pago_folio(bigint, numeric, bigint) from public, anon, authenticated;
grant execute on function registrar_pago_folio(bigint, numeric, bigint) to service_role;

-- 5) Confirmar a mano una transferencia que llegó por liga y quedó en "Revisar" (Banorte a Banorte, o de antes del pedido)
--    El aviso le llega a quien mandó la liga y a la directora; el primero que decide lo cierra para los dos.
create or replace function confirmar_aviso_transferencia(p_aviso bigint, p_llego boolean)
returns text language plpgsql security definer set search_path = public as $$
declare a avisos; t transferencias;
begin
  select * into a from avisos where id = p_aviso and para = auth.uid();
  if a.id is null then raise exception 'Aviso no encontrado'; end if;
  if a.tipo = 'revisar' and a.transferencia_id is not null then
    select * into t from transferencias where id = a.transferencia_id;
    if t.pedido_id is not null or t.venta_id is not null then
      -- Ya lo resolvió otra persona (o ya se usó): solo se cierran los avisos
      update avisos set visto = true where transferencia_id = t.id;
      return 'ya';
    end if;
    if p_llego then
      if t.monto is null or t.monto <= 0 then raise exception 'El comprobante no tiene monto; regístralo con Ingresar monto pagado'; end if;
      perform registrar_pago_folio(a.folio, t.monto, t.id);
      update transferencias set estado = 'liquidada', detalle = 'Confirmada a mano.', revisado_at = now() where id = t.id;
    else
      update transferencias set detalle = 'Se revisó a mano: no se aceptó.', revisado_at = now() where id = t.id;
    end if;
    update avisos set visto = true where transferencia_id = t.id;
  end if;
  update avisos set visto = true where id = p_aviso;
  return 'ok';
end $$;
revoke execute on function confirmar_aviso_transferencia(bigint, boolean) from public, anon;
grant execute on function confirmar_aviso_transferencia(bigint, boolean) to authenticated;

-- ===== 046_columnas_transferencias.sql =====
-- 046: asegura las columnas de transferencias que usa la validación y recarga el caché de Supabase.
-- Se puede correr más de una vez sin riesgo.
alter table transferencias add column if not exists cuenta_destino text;
alter table transferencias add column if not exists liga_id bigint references pago_ligas(id) on delete set null;
notify pgrst, 'reload schema';

-- ===== 047_cuentas_clientes_y_sellos.sql =====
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

-- ===== 048_caja_cliente_y_comprobantes.sql =====
-- 048: (1) Buscar cliente por teléfono en la caja, aunque esté guardado con espacios, guiones o +52. (2) Guardar comprobantes.
-- Solo personal. Se puede correr más de una vez sin riesgo.
create or replace function buscar_cliente_tel(p_tel text) returns setof clientes
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  if tel10(p_tel) is null or length(tel10(p_tel)) < 10 then return; end if;
  return query select * from clientes where tel10(telefono) = tel10(p_tel) order by (user_id is not null) desc, id limit 5;
end $$;
grant execute on function buscar_cliente_tel(text) to authenticated;

-- ---------- Comprobantes guardados ----------
-- Toda foto/PDF de comprobante que se sube (caja, pedidos o liga del cliente) se guarda en una carpeta PRIVADA,
-- para poder revisarla a mano siempre. Solo el personal puede verlas (con liga temporal); la función bright-task las sube.
insert into storage.buckets (id, name, public) values ('comprobantes', 'comprobantes', false) on conflict (id) do nothing;
drop policy if exists "comprobantes ver personal" on storage.objects;
create policy "comprobantes ver personal" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and es_personal());

alter table transferencias add column if not exists archivos text[] not null default '{}';

-- ===== 049_numero_de_cliente.sql =====
-- 049: Número de cliente (1, 2, 3…) para identificarlo en la caja y en "Mi cuenta".
-- A los que ya existen se les asigna en el orden en que se registraron; los nuevos toman el siguiente solo.
-- Se puede correr más de una vez sin riesgo.
alter table clientes add column if not exists numero bigint;
create sequence if not exists clientes_numero_seq;
with s as (
  select id, row_number() over (order by created_at nulls first, id) + (select coalesce(max(numero), 0) from clientes) as n
  from clientes where numero is null
)
update clientes c set numero = s.n from s where c.id = s.id;
select setval('clientes_numero_seq', (select coalesce(max(numero), 0) + 1 from clientes), false);
alter table clientes alter column numero set default nextval('clientes_numero_seq');
create unique index if not exists clientes_numero_uq on clientes (numero);

-- La caja busca por teléfono (10 dígitos) o por número de cliente
create or replace function buscar_cliente_tel(p_tel text) returns setof clientes
language plpgsql stable security definer set search_path = public as $$
declare d text := regexp_replace(coalesce(p_tel, ''), '\D', '', 'g');
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  if length(d) between 1 and 6 then
    return query select * from clientes where numero = d::bigint limit 1;
  elsif length(d) >= 10 then
    return query select * from clientes where tel10(telefono) = tel10(d) order by (user_id is not null) desc, id limit 5;
  end if;
end $$;
grant execute on function buscar_cliente_tel(text) to authenticated;

-- "Mi cuenta" muestra su número de cliente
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

-- 050_quien_capturo_pedido.sql
-- 050: Guardar si un pedido lo capturó el local (colaborador) o la directora.
-- Sirve para el corte: el anticipo que cobra el local va a su caja; los que se toman desde la casa, no.
-- Los pedidos de antes quedan sin dato (se cuentan como del local, igual que hasta hoy).
-- Se puede correr más de una vez sin riesgo.
alter table pedidos add column if not exists creado_rol text;
create or replace function pedidos_poner_creado_rol() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.creado_rol is null then
    select rol into new.creado_rol from perfiles where user_id = auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists pedidos_creado_rol on pedidos;
create trigger pedidos_creado_rol before insert on pedidos for each row execute function pedidos_poner_creado_rol();

-- 051_sabor_datil.sql
-- 051: sabor Dátil para cupcakes y panqués
-- Se puede correr más de una vez sin duplicar.

-- Cupcakes (el precio es el mismo para todos los cupcakes)
insert into sabores_cupcakes (nombre)
select 'Dátil'
where not exists (
  select 1 from sabores_cupcakes s
  where translate(lower(s.nombre), 'á', 'a') = 'datil'
);

-- Panqués: mismo precio que plátano y zanahoria ($250). Si es otro, cámbialo aquí abajo.
insert into panques (nombre, precio) values ('datil', 250)
on conflict (nombre) do nothing;

notify pgrst, 'reload schema';

-- 052_domicilio_y_repartidor.sql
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

-- 053_decoracion_navidena.sql
-- 053: Decoración navideña (temporada). Precio según el tamaño del pastel; deja de aparecer después del 25 de diciembre.
-- Los precios y las fechas se cambian aquí (tabla extras_temporada). Se puede correr más de una vez.

create table if not exists extras_temporada (
  id bigint generated always as identity primary key,
  clave text not null,           -- 'navidena'
  nombre text not null,          -- lo que se ve en pantalla
  tamano text not null,          -- tamaño del pastel (mini, chico, mediano, grande)
  precio numeric not null,
  desde date,                    -- vacío = desde ya
  hasta date,                    -- último día que aparece
  unique (clave, tamano)
);
alter table extras_temporada enable row level security;
drop policy if exists "extras temporada lectura" on extras_temporada;
create policy "extras temporada lectura" on extras_temporada for select to authenticated using (es_personal());

insert into extras_temporada (clave, nombre, tamano, precio, desde, hasta) values
  ('navidena', 'Decoración navideña', 'mini',    50,  null, '2026-12-25'),
  ('navidena', 'Decoración navideña', 'chico',   75,  null, '2026-12-25'),
  ('navidena', 'Decoración navideña', 'mediano', 150, null, '2026-12-25'),
  ('navidena', 'Decoración navideña', 'grande',  200, null, '2026-12-25')
on conflict (clave, tamano) do update set precio = excluded.precio, hasta = excluded.hasta, nombre = excluded.nombre;

-- En el pedido: si lleva decoración navideña y cuánto se cobró por ella (ya va sumado en el precio)
alter table pedidos add column if not exists deco_navidena boolean not null default false;
alter table pedidos add column if not exists deco_navidena_precio numeric;

notify pgrst, 'reload schema';

-- 054_velas.sql
-- 054: Velas y toppers (nueva sección en Punto de venta y en Productos del día)
-- Los precios se cambian aquí. Para agregar un producto nuevo, agrega un renglón. Se puede correr más de una vez.

create table if not exists velas (
  id bigint generated always as identity primary key,
  nombre text not null unique,   -- como se ve en pantalla
  precio numeric not null,
  orden int not null default 0
);
alter table velas enable row level security;
drop policy if exists "catalogo lectura velas" on velas;
create policy "catalogo lectura velas" on velas for select to authenticated using (es_personal());

insert into velas (nombre, precio, orden) values
  ('Velas twist',                         100, 1),
  ('Velas sencillas',                      60, 2),
  ('Velas de colores',                    100, 3),
  ('Chisperos',                            50, 4),
  ('Topper acrílico',                     100, 5),
  ('Topper acrílico de color',            170, 6),
  ('Topper acrílico de colores o especial', 280, 7),
  ('Topper flexible',                      25, 8),
  ('Números acrílicos',                    50, 9)
on conflict (nombre) do update set precio = excluded.precio, orden = excluded.orden;

-- Productos del día: sección de velas (existencia, entradas, cierre, merma)
alter table cierres_dia add column if not exists velas jsonb default '{}'::jsonb;
alter table cierres_dia add column if not exists velas_listo boolean default false;

notify pgrst, 'reload schema';

-- ===== 055 Facturas =====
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

-- ===== 056 Decoración navideña en la página =====
-- 056: la página pública puede leer los precios de temporada (decoración navideña), para ofrecerla al agendar.
drop policy if exists "extras temporada publico" on extras_temporada;
create policy "extras temporada publico" on extras_temporada for select to anon using (true);

-- ===== 057 =====
-- 057: los clientes con cuenta (sesión iniciada) también leen los precios de temporada; antes solo anon y el personal.
drop policy if exists "extras temporada publico" on extras_temporada;
create policy "extras temporada publico" on extras_temporada for select to anon, authenticated using (true);

-- ===== 058 Confirmar transferencia a mano =====
-- 058: la directora puede confirmar a mano una transferencia que Banxico no puede revisar
-- (ej. Banorte → Banorte, que no pasa por SPEI) después de verla en la app del banco.
create or replace function transferencia_confirmar_mano(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  update transferencias set estado = 'liquidada', revisado_at = now(),
    detalle = 'Confirmada a mano por la directora (revisada en la app del banco).'
  where id = p_id and estado <> 'liquidada';
end $$;
revoke execute on function transferencia_confirmar_mano(bigint) from public, anon;
grant execute on function transferencia_confirmar_mano(bigint) to authenticated;

-- ===== 059 Envíos y compras del repartidor =====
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

-- ===== 060 =====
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

-- ===== 061 =====
-- 061: Facturas con perfil de Contadores, constancia leída con IA y envío de la factura por correo.
--  · Perfil "contador": solo ve la pestaña Facturas (por hacer / enviadas). No ve ventas ni nada más.
--  · El cliente puede subir su constancia de situación fiscal (opcional): la IA llena los campos, el cliente
--    confirma y el archivo se guarda en la carpeta privada "facturas" (constancias/<cliente>/...).
--  · El contador sube el XML y el PDF de la factura (cfdi/<solicitud>/...). Luego se le manda al cliente por correo.
--  · Estados: pendiente → hecha (archivos subidos) → enviada (correo mandado). cancelada libera los folios.
-- Se puede correr más de una vez.

-- 1) Perfil contador
alter table perfiles drop constraint if exists rol_valido;
alter table perfiles add constraint rol_valido check (rol in ('director','colaborador','produccion','repartidor','contador'));
create or replace function es_facturacion() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','contador'));
$$;
revoke execute on function es_facturacion() from public, anon;
grant execute on function es_facturacion() to authenticated;

-- 2) Solicitudes: estado "enviada", archivos de la factura y datos del correo
alter table facturas_solicitudes drop constraint if exists facturas_solicitudes_estado_check;
alter table facturas_solicitudes add constraint facturas_solicitudes_estado_check check (estado in ('pendiente','hecha','enviada','cancelada'));
alter table facturas_solicitudes add column if not exists archivos jsonb;          -- {xml, pdf, otros:[...]} rutas en la carpeta "facturas"
alter table facturas_solicitudes add column if not exists uuid_fiscal text;        -- folio fiscal (sale del XML)
alter table facturas_solicitudes add column if not exists enviada_at timestamptz;
alter table facturas_solicitudes add column if not exists enviada_a text;
alter table facturas_solicitudes add column if not exists envio_error text;

drop policy if exists "facturas ver director" on facturas_solicitudes;
drop policy if exists "facturas ver facturacion" on facturas_solicitudes;
create policy "facturas ver facturacion" on facturas_solicitudes for select to authenticated using (es_facturacion());

-- 3) Carpeta privada "facturas"
insert into storage.buckets (id, name, public) values ('facturas', 'facturas', false) on conflict (id) do nothing;
drop policy if exists "facturas ver" on storage.objects;
create policy "facturas ver" on storage.objects for select to authenticated using (bucket_id = 'facturas' and es_facturacion());
drop policy if exists "facturas subir cfdi" on storage.objects;
create policy "facturas subir cfdi" on storage.objects for insert to authenticated with check (bucket_id = 'facturas' and name like 'cfdi/%' and es_facturacion());
drop policy if exists "facturas borrar cfdi" on storage.objects;
create policy "facturas borrar cfdi" on storage.objects for delete to authenticated using (bucket_id = 'facturas' and name like 'cfdi/%' and es_facturacion());

-- 4) Marcar (directora o contador)
create or replace function factura_marcar(p_id bigint, p_estado text, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_facturacion() then raise exception 'Sin permiso'; end if;
  if p_estado not in ('pendiente','hecha','cancelada') then raise exception 'Estado no válido'; end if;
  if exists (select 1 from facturas_solicitudes where id = p_id and estado = 'cancelada') then raise exception 'Esa solicitud ya está cancelada.'; end if;
  update facturas_solicitudes set estado = p_estado,
    hecha_at = case when p_estado = 'hecha' then coalesce(hecha_at, now()) when p_estado = 'pendiente' then null else hecha_at end,
    hecha_por = case when p_estado = 'hecha' then coalesce(hecha_por, auth.uid()) when p_estado = 'pendiente' then null else hecha_por end,
    nota = coalesce(p_nota, nota)
  where id = p_id;
  if p_estado = 'cancelada' then delete from facturas_conceptos where solicitud_id = p_id; end if;
end $$;
revoke execute on function factura_marcar(bigint, text, text) from public, anon;
grant execute on function factura_marcar(bigint, text, text) to authenticated;

-- 5) El contador sube los archivos de la factura → queda "hecha" (lista para mandar al cliente)
create or replace function factura_archivos(p_id bigint, p_archivos jsonb, p_uuid text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_estado text;
begin
  if not es_facturacion() then raise exception 'Sin permiso'; end if;
  select estado into v_estado from facturas_solicitudes where id = p_id;
  if v_estado is null then raise exception 'No se encontró la solicitud.'; end if;
  if v_estado = 'cancelada' then raise exception 'Esa solicitud está cancelada.'; end if;
  if coalesce(p_archivos->>'xml', '') = '' and coalesce(p_archivos->>'pdf', '') = '' then raise exception 'Sube por lo menos el XML o el PDF.'; end if;
  if coalesce(p_archivos->>'xml', 'cfdi/' || p_id || '/') not like 'cfdi/' || p_id || '/%'
     or coalesce(p_archivos->>'pdf', 'cfdi/' || p_id || '/') not like 'cfdi/' || p_id || '/%' then raise exception 'Archivos no válidos.'; end if;
  update facturas_solicitudes set archivos = p_archivos, uuid_fiscal = nullif(upper(trim(coalesce(p_uuid, ''))), ''),
    estado = case when estado = 'enviada' then 'enviada' else 'hecha' end,
    hecha_at = coalesce(hecha_at, now()), hecha_por = coalesce(hecha_por, auth.uid())
  where id = p_id;
end $$;
revoke execute on function factura_archivos(bigint, jsonb, text) from public, anon;
grant execute on function factura_archivos(bigint, jsonb, text) to authenticated;

-- 6) Datos fiscales: además guarda la constancia (si la subió) y que el cliente confirmó lo que leyó la IA
create or replace function mi_fiscal_guardar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v jsonb; v_const text;
begin
  select id into v_id from clientes where user_id = auth.uid();
  if v_id is null then raise exception 'Cuenta no encontrada'; end if;
  v_const := nullif(trim(coalesce(p->>'constancia', '')), '');
  if v_const is not null and v_const not like 'constancias/' || v_id || '/%' then v_const := null; end if;
  v := jsonb_build_object(
    'rfc', upper(regexp_replace(coalesce(p->>'rfc', ''), '\s', '', 'g')),
    'razon_social', upper(trim(regexp_replace(coalesce(p->>'razon_social', ''), '\s+', ' ', 'g'))),
    'cp', regexp_replace(coalesce(p->>'cp', ''), '\D', '', 'g'),
    'regimen', trim(coalesce(p->>'regimen', '')),
    'uso_cfdi', trim(coalesce(p->>'uso_cfdi', '')),
    'correo', lower(trim(coalesce(p->>'correo', ''))));
  if v_const is not null then v := v || jsonb_build_object('constancia', v_const, 'constancia_at', now()); end if;
  if v->>'rfc' !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' then raise exception 'El RFC no es válido. Revisa que tenga 12 o 13 caracteres.'; end if;
  if length(v->>'razon_social') < 3 then raise exception 'Escribe tu nombre o razón social.'; end if;
  if v->>'cp' !~ '^[0-9]{5}$' then raise exception 'El código postal debe tener 5 números.'; end if;
  if v->>'regimen' !~ '^[0-9]{3}$' then raise exception 'Escoge tu régimen fiscal.'; end if;
  if v->>'uso_cfdi' !~ '^[A-Z][0-9]{2}$' then raise exception 'Escoge el uso de la factura.'; end if;
  if v->>'correo' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido para mandarte la factura.'; end if;
  if length(v::text) > 2000 then raise exception 'Los datos son demasiado largos.'; end if;
  -- Si no subió constancia nueva, se queda la que ya tenía
  update clientes set fiscal = case when v_const is null and fiscal ? 'constancia'
      then v || jsonb_build_object('constancia', fiscal->'constancia', 'constancia_at', fiscal->'constancia_at') else v end
  where id = v_id returning fiscal into v;
  return v;
end $$;
revoke execute on function mi_fiscal_guardar(jsonb) from public, anon;
grant execute on function mi_fiscal_guardar(jsonb) to authenticated;

-- ===== 062: decoración navideña en el local (mini y chico, $75). Precio gobernado aquí. =====
insert into extras_temporada (clave, nombre, tamano, precio, hasta)
select 'navidena_local', 'Decoración navideña (local)', t, 75, '2026-12-25' from unnest(array['mini','chico']) t
where not exists (select 1 from extras_temporada where clave='navidena_local' and tamano=t);

-- ===== 063 =====
-- 063: las transferencias "Banxico no la encuentra" se revisan solas cada 10 minutos (3 a la vez, para que Banxico no bloquee).
-- Acción "cron_revisar" en la función bright-task. El secreto vive en config_privada (sin políticas: solo lo leen el
-- servidor y la función); aquí NO se guarda el valor.
create extension if not exists pg_net;
create extension if not exists pg_cron;
create table if not exists config_privada (clave text primary key, valor text not null);
alter table config_privada enable row level security;
-- insert into config_privada (clave, valor) values ('cron_secreto', '<secreto>');   -- se hizo aparte
select cron.schedule('revisar-transferencias', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://cmdiowwxpectngfidpuc.supabase.co/functions/v1/bright-task',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('accion', 'cron_revisar', 'secreto', (select valor from config_privada where clave = 'cron_secreto')),
    timeout_milliseconds := 120000);
$$);

-- ===== 064 =====
alter table transferencias add column if not exists releida_ia boolean not null default false;   -- la revisión automática relee con IA una sola vez las que no tienen monto
-- ===== 065 =====
-- 065: Estadísticas de la página conniereposteria.com (solo las ve la directora).
-- La página guarda, anónimo, cada visita y lo que hace la gente (abrir un producto, agregar al carrito, empezar y enviar un pedido).
-- No se guarda nombre, teléfono ni nada personal: solo un identificador al azar del navegador.
create table if not exists web_eventos (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  visitante text not null check (length(visitante) between 8 and 40),
  sesion text not null check (length(sesion) between 8 and 40),
  tipo text not null check (tipo in ('visita','producto','carrito','pedido_abierto','pedido_enviado','sucursal','factura','cuenta')),
  detalle text check (length(detalle) <= 120),
  origen text check (length(origen) <= 40),
  dispositivo text check (length(dispositivo) <= 20)
);
create index if not exists web_eventos_fecha_idx on web_eventos(created_at);
alter table web_eventos enable row level security;
drop policy if exists "web_eventos registrar" on web_eventos;
create policy "web_eventos registrar" on web_eventos for insert to anon, authenticated with check (true);
grant insert on web_eventos to anon, authenticated;
-- Nadie la lee directo: el resumen sale de web_resumen (solo directora)

create or replace function web_resumen(desde date, hasta date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d0 timestamptz := desde::timestamp at time zone 'America/Mazatlan';
        d1 timestamptz := (hasta + 1)::timestamp at time zone 'America/Mazatlan';
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  if hasta - desde > 400 then raise exception 'Rango no permitido'; end if;
  return jsonb_build_object(
    'visitantes', (select count(distinct visitante) from web_eventos where created_at >= d0 and created_at < d1),
    'visitas', (select count(distinct sesion) from web_eventos where created_at >= d0 and created_at < d1),
    'vieron_producto', (select count(distinct sesion) from web_eventos where tipo = 'producto' and created_at >= d0 and created_at < d1),
    'carrito', (select count(distinct sesion) from web_eventos where tipo = 'carrito' and created_at >= d0 and created_at < d1),
    'abrieron_pedido', (select count(distinct sesion) from web_eventos where tipo = 'pedido_abierto' and created_at >= d0 and created_at < d1),
    'enviaron_pedido', (select count(distinct sesion) from web_eventos where tipo = 'pedido_enviado' and created_at >= d0 and created_at < d1),
    'nuevos', (select count(*) from (select visitante, min(created_at) m from web_eventos group by visitante) x where m >= d0 and m < d1),
    'por_dia', (select coalesce(jsonb_agg(x order by x.dia), '[]'::jsonb) from (
        select (created_at at time zone 'America/Mazatlan')::date dia, count(distinct visitante) visitantes,
               count(distinct sesion) filter (where tipo = 'pedido_enviado') pedidos
        from web_eventos where created_at >= d0 and created_at < d1 group by 1) x),
    'origenes', (select coalesce(jsonb_agg(x order by x.n desc), '[]'::jsonb) from (
        select coalesce(nullif(origen, ''), 'directo') origen, count(distinct sesion) n
        from web_eventos where tipo = 'visita' and created_at >= d0 and created_at < d1 group by 1) x),
    'productos', (select coalesce(jsonb_agg(x order by x.n desc), '[]'::jsonb) from (
        select detalle, count(distinct sesion) n from web_eventos where tipo = 'producto' and detalle is not null and created_at >= d0 and created_at < d1
        group by 1 order by 2 desc limit 12) x),
    'agregados', (select coalesce(jsonb_agg(x order by x.n desc), '[]'::jsonb) from (
        select detalle, count(*) n from web_eventos where tipo = 'carrito' and detalle is not null and created_at >= d0 and created_at < d1
        group by 1 order by 2 desc limit 12) x),
    'secciones', (select coalesce(jsonb_agg(x order by x.n desc), '[]'::jsonb) from (
        select tipo, count(distinct sesion) n from web_eventos where tipo in ('sucursal','factura','cuenta') and created_at >= d0 and created_at < d1 group by 1) x),
    'dispositivos', (select coalesce(jsonb_agg(x order by x.n desc), '[]'::jsonb) from (
        select coalesce(dispositivo, '?') dispositivo, count(distinct visitante) n from web_eventos where created_at >= d0 and created_at < d1 group by 1) x),
    'horas', (select coalesce(jsonb_agg(x order by x.h), '[]'::jsonb) from (
        select extract(hour from created_at at time zone 'America/Mazatlan')::int h, count(distinct sesion) n
        from web_eventos where tipo = 'visita' and created_at >= d0 and created_at < d1 group by 1) x)
  );
end $$;
revoke execute on function web_resumen(date, date) from public, anon;
grant execute on function web_resumen(date, date) to authenticated;

-- transferencias.estado ahora también puede ser repetida (copia de un comprobante ya confirmado; ver historial/066)

drop policy if exists "pedidos ver colaborador" on pedidos;
create policy "pedidos ver colaborador" on pedidos for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'colaborador'));

create table if not exists pronostico_registro (
  fecha date primary key,
  sugerido jsonb not null default '{}'::jsonb,
  llevado jsonb not null default '{}'::jsonb,
  detalle jsonb not null default '{}'::jsonb,
  registrado_por uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table pronostico_registro enable row level security;
drop policy if exists "pronostico registro personal" on pronostico_registro;
create policy "pronostico registro personal" on pronostico_registro for all to authenticated
  using (exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol in ('director','produccion','colaborador')))
  with check (exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol in ('director','produccion','colaborador')));
-- 068 (2026-12-08) Envíos de producción al local.
-- Producción marca en Por hacer lo que se llevó (pasteles, cupcakes, cuchareables, panqués) y queda "enviado".
-- En el local (punto de venta) lo confirman con "Sí llegó" (con la cantidad que de verdad llegó) o "No llegó".
-- Al confirmar, se suma solo como entrada (IN) del día en el Cierre diario.
-- "Se regresó a arreglar" (pastel roto): se resta de la entrada del día (no es venta ni merma) y producción lo ve para mandarlo otra vez.
create table if not exists envios_local (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  fecha date not null,
  cat text not null check (cat in ('pasteles','cupcakes','individuales','panques')),
  producto text not null,
  tam text not null default '',
  cantidad numeric not null check (cantidad > 0),
  estado text not null default 'enviado' check (estado in ('enviado','recibido','rechazado','regresado','arreglado')),
  recibido numeric,
  enviado_por uuid references auth.users(id),
  recibido_por uuid references auth.users(id),
  recibido_at timestamptz,
  nota text
);
create index if not exists envios_local_fecha on envios_local (fecha);
alter table envios_local enable row level security;
drop policy if exists "envios ver" on envios_local;
create policy "envios ver" on envios_local for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')));
drop policy if exists "envios produccion" on envios_local;
create policy "envios produccion" on envios_local for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')));

-- Suma (o resta) a la entrada IN del día en cierres_dia
create or replace function cierre_sumar_in(p_cat text, p_prod text, p_tam text, p_cant numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_fecha date := (now() at time zone 'America/Mazatlan')::date; v_cerrado boolean; v_json jsonb; v_item jsonb; v_in numeric;
begin
  if p_cat not in ('pasteles','cupcakes','individuales','panques') then raise exception 'Categoría no válida'; end if;
  insert into cierres_dia (fecha) values (v_fecha) on conflict (fecha) do nothing;
  execute format('select %I, cerrado from cierres_dia where fecha = $1 for update', p_cat) into v_json, v_cerrado using v_fecha;
  if coalesce(v_cerrado, false) then raise exception 'El día ya está cerrado'; end if;
  v_json := coalesce(v_json, '{}'::jsonb);
  if p_cat = 'pasteles' then
    v_item := coalesce(v_json -> p_prod -> p_tam, '{}'::jsonb);
    v_in := coalesce(nullif(v_item ->> 'in', '')::numeric, 0) + p_cant;
    v_json := jsonb_set(v_json, array[p_prod], coalesce(v_json -> p_prod, '{}'::jsonb) || jsonb_build_object(p_tam, v_item || jsonb_build_object('in', v_in)));
  else
    v_item := coalesce(v_json -> p_prod, '{}'::jsonb);
    v_in := coalesce(nullif(v_item ->> 'in', '')::numeric, 0) + p_cant;
    v_json := jsonb_set(v_json, array[p_prod], v_item || jsonb_build_object('in', v_in));
  end if;
  execute format('update cierres_dia set %I = $1 where fecha = $2', p_cat) using v_json, v_fecha;
end $$;
revoke all on function cierre_sumar_in(text, text, text, numeric) from public, anon, authenticated;

create or replace function envio_recibir(p_id bigint, p_cantidad numeric) returns void
language plpgsql security definer set search_path = public as $$
declare e envios_local;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'Cantidad no válida'; end if;
  select * into e from envios_local where id = p_id for update;
  if e.id is null or e.estado <> 'enviado' then raise exception 'Este envío ya se había contestado'; end if;
  update envios_local set estado = case when p_cantidad = 0 then 'rechazado' else 'recibido' end, recibido = p_cantidad,
    recibido_por = auth.uid(), recibido_at = now() where id = p_id;
  if p_cantidad > 0 then perform cierre_sumar_in(e.cat, e.producto, e.tam, p_cantidad); end if;
end $$;
grant execute on function envio_recibir(bigint, numeric) to authenticated;

create or replace function pastel_regresar(p_prod text, p_tam text, p_cant numeric, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_cant is null or p_cant <= 0 then raise exception 'Cantidad no válida'; end if;
  if p_tam not in ('mini','chico') then raise exception 'Tamaño no válido'; end if;
  insert into envios_local (fecha, cat, producto, tam, cantidad, estado, enviado_por, nota)
    values ((now() at time zone 'America/Mazatlan')::date, 'pasteles', p_prod, p_tam, p_cant, 'regresado', auth.uid(), p_nota);
  perform cierre_sumar_in('pasteles', p_prod, p_tam, -p_cant);
end $$;
grant execute on function pastel_regresar(text, text, numeric, text) to authenticated;
-- 069 (2026-12-08) Conteo de cajas y bases (10, 12, 14 y 16 pulgadas) desde Producción.
-- Aviso a la directora cuando quedan pocas: 10 y 12 pulgadas al llegar a 50; 14 y 16 al llegar a 30.
create table if not exists empaques (
  tipo text not null check (tipo in ('caja','base')),
  medida int not null,
  cantidad int not null default 0,
  minimo int not null,
  avisado boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_por uuid references auth.users(id),
  primary key (tipo, medida)
);
insert into empaques (tipo, medida, minimo) values
  ('caja',10,50),('caja',12,50),('caja',14,30),('caja',16,30),
  ('base',10,50),('base',12,50),('base',14,30),('base',16,30)
on conflict (tipo, medida) do nothing;
alter table empaques enable row level security;
drop policy if exists "empaques ver" on empaques;
create policy "empaques ver" on empaques for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')));

-- Guardar el conteo; si alguna queda en el mínimo o menos, aviso a la directora (una vez, hasta que vuelva a subir)
create or replace function empaques_guardar(p_conteo jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_cant int; v_bajos text := '';
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')) then raise exception 'Sin permiso'; end if;
  for r in select * from empaques loop
    if p_conteo ? (r.tipo || '_' || r.medida) then
      v_cant := greatest(0, (p_conteo ->> (r.tipo || '_' || r.medida))::int);
      update empaques set cantidad = v_cant, updated_at = now(), updated_por = auth.uid(),
        avisado = case when v_cant > r.minimo then false else avisado end
        where tipo = r.tipo and medida = r.medida;
      if v_cant <= r.minimo and not r.avisado then
        v_bajos := v_bajos || case when v_bajos = '' then '' else ', ' end || initcap(r.tipo) || 's de ' || r.medida || '" (quedan ' || v_cant || ')';
        update empaques set avisado = true where tipo = r.tipo and medida = r.medida;
      end if;
    end if;
  end loop;
  if v_bajos <> '' then
    insert into avisos (para, tipo, texto)
      select user_id, 'revisar', 'Comprar empaques: ' || v_bajos || '.' from perfiles where rol = 'director';
  end if;
end $$;
grant execute on function empaques_guardar(jsonb) to authenticated;
-- 070 (2026-12-08) Cupcakes de coco = especial con coco arriba (el coco se pone en el local).
-- Producción manda todo como Especial; al confirmar en el local se dice cuántos llevan coco y esos entran como "Coco".
alter table envios_local add column if not exists detalle jsonb not null default '{}'::jsonb;
drop function if exists envio_recibir(bigint, numeric);
create or replace function envio_recibir(p_id bigint, p_cantidad numeric, p_coco numeric default 0) returns void
language plpgsql security definer set search_path = public as $$
declare e envios_local; v_coco numeric := 0;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'Cantidad no válida'; end if;
  select * into e from envios_local where id = p_id for update;
  if e.id is null or e.estado <> 'enviado' then raise exception 'Este envío ya se había contestado'; end if;
  if e.cat = 'cupcakes' and e.producto = 'Especial' then v_coco := greatest(0, least(coalesce(p_coco, 0), p_cantidad)); end if;
  update envios_local set estado = case when p_cantidad = 0 then 'rechazado' else 'recibido' end, recibido = p_cantidad,
    recibido_por = auth.uid(), recibido_at = now(),
    detalle = detalle || case when v_coco > 0 then jsonb_build_object('coco_recibido', v_coco) else '{}'::jsonb end
    where id = p_id;
  if p_cantidad - v_coco > 0 then perform cierre_sumar_in(e.cat, e.producto, e.tam, p_cantidad - v_coco); end if;
  if v_coco > 0 then perform cierre_sumar_in('cupcakes', 'Coco', '', v_coco); end if;
end $$;
grant execute on function envio_recibir(bigint, numeric, numeric) to authenticated;
-- 071 (2026-12-12) Entregar (o registrar) con una transferencia que todavía no se confirma.
-- El pedido NO queda pagado: la transferencia se liga al pedido como "pago pendiente" y el pedido muestra
-- "Transferencia por confirmar $X". Cuando la transferencia se confirma (Banxico o "Ya llegó"), el pago se registra solo.
alter table transferencias add column if not exists pago_pendiente boolean not null default false;
alter table pedidos add column if not exists transf_pendiente numeric not null default 0;

-- Registra el pago de una transferencia ya confirmada en su pedido (todo el folio) y quita el "por confirmar"
create or replace function aplicar_transferencia_pendiente(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare t transferencias; v_folio bigint; v_monto numeric;
begin
  select * into t from transferencias where id = p_id for update;
  if t.id is null or not t.pago_pendiente or t.estado <> 'liquidada' or t.pedido_id is null then return; end if;
  v_monto := coalesce(t.monto, 0);
  update transferencias set pago_pendiente = false where id = t.id;
  update pedidos set transf_pendiente = greatest(0, transf_pendiente - v_monto) where id = t.pedido_id;
  if v_monto <= 0 then return; end if;
  select folio into v_folio from pedidos where id = t.pedido_id;
  if v_folio is not null then
    perform registrar_pago_folio(v_folio, v_monto, t.id);
  else
    update pedidos set pagos = coalesce(pagos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('monto', v_monto, 'metodo', 'transferencia', 'fecha', now(), 'origen', 'transferencia confirmada'))
      where id = t.pedido_id;
  end if;
end $$;
revoke all on function aplicar_transferencia_pendiente(bigint) from public, anon, authenticated;

create or replace function trg_transferencia_confirmada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'liquidada' and new.pago_pendiente and new.pedido_id is not null then
    perform aplicar_transferencia_pendiente(new.id);
  end if;
  return null;
end $$;
drop trigger if exists transferencia_confirmada on transferencias;
create trigger transferencia_confirmada after update of estado on transferencias
  for each row when (new.estado = 'liquidada' and old.estado is distinct from 'liquidada') execute function trg_transferencia_confirmada();

-- Desde el punto de venta o Pedidos: deja la transferencia (sin confirmar) como pago pendiente del pedido.
-- p_entregar: además marca los pedidos como entregados (sin dar por pagado lo que falta).
create or replace function pedido_pago_pendiente(p_pedidos bigint[], p_transferencia bigint, p_monto numeric, p_entregar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare t transferencias; v_monto numeric;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_pedidos is null or array_length(p_pedidos, 1) is null then raise exception 'Falta el pedido'; end if;
  if p_entregar then
    if exists (select 1 from pedidos where id = any(p_pedidos) and entregado) then raise exception 'Uno de los pedidos ya estaba entregado'; end if;
    update pedidos set entregado = true, entregado_at = now() where id = any(p_pedidos);
  end if;
  if p_transferencia is null then return; end if;
  select * into t from transferencias where id = p_transferencia for update;
  if t.id is null then raise exception 'No se encontró la transferencia'; end if;
  if t.estado = 'otra_cuenta' then raise exception 'El comprobante es a otra cuenta'; end if;
  if t.venta_id is not null or (t.pedido_id is not null and t.pedido_id <> all(p_pedidos)) then raise exception 'Este comprobante ya se usó en otro pago'; end if;
  v_monto := coalesce(t.monto, p_monto, 0);
  update transferencias set pedido_id = p_pedidos[1], pago_pendiente = true, monto = coalesce(monto, p_monto) where id = t.id;
  update pedidos set transf_pendiente = transf_pendiente + v_monto where id = p_pedidos[1];
  if t.estado = 'liquidada' then perform aplicar_transferencia_pendiente(t.id); end if;
end $$;
grant execute on function pedido_pago_pendiente(bigint[], bigint, numeric, boolean) to authenticated;

-- 072: registrar_pago_folio usa r pedidos%rowtype (ver historial/072)
-- 073 (2026-12-12) inventario_reinicio(cat, desde): "borrón y cuenta nueva" de una sección del inventario.
--   Se aplicó a 'coronas' el 12 dic 2026 ~16:25: desde ese momento coronas arrancan en 0 (lo anterior no cuenta).
create table if not exists inventario_reinicio (cat text primary key, desde timestamptz not null default now(), hecho_por uuid references auth.users(id), nota text);
alter table inventario_reinicio enable row level security;
create policy "reinicio ver" on inventario_reinicio for select to authenticated using (es_personal());
create policy "reinicio director" on inventario_reinicio for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
-- 074 (2026-12-12) Apartados en el punto de venta: venta pagada con cliente identificado; sale del inventario y queda
--   "por recoger" hasta que se marca "Ya se lo llevó".
alter table ventas add column if not exists apartado boolean not null default false;
alter table ventas add column if not exists apartado_cliente bigint references clientes(id);
alter table ventas add column if not exists apartado_nombre text;
alter table ventas add column if not exists apartado_entregado_at timestamptz;
-- funciones venta_apartar(p_venta, p_cliente, p_nombre) y venta_apartado_entregar(p_venta): es_personal(), security definer

-- ===== 075 (12-dic-2026): contador fuera de es_personal; pedidos_marcar_entregados_pagados =====
-- 075 · Auditoría (12-dic-2026)
-- 1) El perfil de Contadores deja de contar como "personal" (solo ve Facturas; no puede registrar ventas, canjear premios, ver clientes ni comprobantes).
create or replace function es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol not in ('repartidor','contador'));
$$;

-- 2) Directora: marcar como entregados los pedidos de días pasados que YA están pagados completos.
--    Los que tienen saldo pendiente NO se tocan (siguen apareciendo como pendientes de pago).
--    entregado_at = su fecha de entrega (no hoy), para no mover nada en reportes.
create or replace function pedidos_marcar_entregados_pagados() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  update pedidos p set entregado = true, entregado_at = coalesce(p.entregado_at, p.fecha_entrega)
  where not coalesce(p.entregado, false)
    and p.fecha_entrega < date_trunc('day', now() at time zone 'America/Mazatlan') at time zone 'America/Mazatlan'
    and coalesce(p.precio,0) + pedido_domicilio(p) - coalesce(p.anticipo,0) - coalesce(p.pago_entrega,0) - coalesce(p.descuento_entrega,0)
        - (select coalesce(sum((x->>'monto')::numeric),0) from jsonb_array_elements(coalesce(p.pagos,'[]'::jsonb)) x) <= 0.009
    and coalesce(p.transf_pendiente,0) <= 0;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function pedidos_marcar_entregados_pagados() from public, anon;
grant execute on function pedidos_marcar_entregados_pagados() to authenticated;

-- ===== 076 (17-dic-2026) =====
-- 076 · Cheesecake mini (catálogo) y sabor Lotus con precio extra por tamaño (17-dic-2026)
insert into tamanos_pastel (tamano, precio, personas) select 'cheesecake_mini', 450, 6 where not exists (select 1 from tamanos_pastel where tamano='cheesecake_mini');
alter table sabores_pasteles add column if not exists extra_tamano jsonb;
comment on column sabores_pasteles.extra_tamano is 'Precio extra de este sabor por tamaño, ej. {"cheesecake_mini":50,"cheesecake":100}';
insert into sabores_pasteles (nombre, incluye_corona, descripcion, pan, betun, extra_tamano)
select 'cc_lotus', false, 'Lotus', 'Cheesecake', null, '{"cheesecake_mini":50,"cheesecake":100}'::jsonb
where not exists (select 1 from sabores_pasteles where nombre = 'cc_lotus');

-- ===== 077 (19-dic-2026) asistente de Instagram =====
-- 077 · Asistente de Instagram (19-dic-2026)
-- Configuración (una sola fila): prender/apagar, pedidos cerrados, instrucciones del dueño para el bot.
create table if not exists asistente_config (
  id int primary key default 1 check (id = 1),
  activo boolean not null default false,
  pedidos_cerrados boolean not null default false,
  instrucciones text not null default '',
  updated_at timestamptz default now()
);
insert into asistente_config (id) values (1) on conflict (id) do nothing;

-- Un renglón por persona que escribe por Instagram
create table if not exists asistente_chats (
  ig_id text primary key,                    -- ID de Instagram de la persona (IGSID)
  usuario text, nombre text,
  estado text not null default 'bot' check (estado in ('bot','escalado','humano')),
  motivo text,                               -- por qué se pasó a una persona
  humano_hasta timestamptz,                  -- si el dueño contestó desde Instagram, el bot no habla hasta esta hora
  ultimo_at timestamptz default now(),
  created_at timestamptz default now()
);
-- Mensajes (cliente, bot o dueño)
create table if not exists asistente_mensajes (
  id bigint generated always as identity primary key,
  ig_id text not null references asistente_chats(ig_id) on delete cascade,
  de text not null check (de in ('cliente','bot','dueno')),
  texto text, adjuntos jsonb, mid text unique,
  created_at timestamptz default now()
);
create index if not exists asistente_mensajes_chat on asistente_mensajes (ig_id, created_at desc);

alter table asistente_config enable row level security;
alter table asistente_chats enable row level security;
alter table asistente_mensajes enable row level security;
drop policy if exists "asistente config directora" on asistente_config;
create policy "asistente config directora" on asistente_config for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
drop policy if exists "asistente chats directora" on asistente_chats;
create policy "asistente chats directora" on asistente_chats for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
drop policy if exists "asistente mensajes directora" on asistente_mensajes;
create policy "asistente mensajes directora" on asistente_mensajes for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));

-- ===== 078 Punto de venta: pasar a mañana un pedido de hoy (recoge en local) =====
-- 078: el punto de venta puede pasar a mañana un pedido de HOY que no vinieron a recoger (recoge en local, sin entregar).
-- Se mueve todo su grupo (mismo cliente, varios productos). Misma hora, pero nunca después de las 3:00 pm.
create or replace function public.pos_pasar_a_manana(p_id bigint)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare p pedidos%rowtype; hoy date := (now() at time zone 'America/Mazatlan')::date; n integer;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid()) then raise exception 'Sin permiso'; end if;
  select * into p from pedidos where id = p_id;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if coalesce(p.entregado, false) then raise exception 'Ese pedido ya se entregó'; end if;
  if coalesce(p.entrega, 'recoger') not in ('recoger', 'local') then raise exception 'Solo pedidos que se recogen en el local'; end if;
  if (p.fecha_entrega at time zone 'America/Mazatlan')::date <> hoy then raise exception 'Solo se pueden pasar pedidos de hoy'; end if;
  update pedidos x set fecha_entrega = ((hoy + 1) + least((x.fecha_entrega at time zone 'America/Mazatlan')::time, time '15:00')) at time zone 'America/Mazatlan'
  where (x.id = p.id or (p.grupo is not null and x.grupo = p.grupo))
    and not coalesce(x.entregado, false)
    and coalesce(x.entrega, 'recoger') in ('recoger', 'local')
    and (x.fecha_entrega at time zone 'America/Mazatlan')::date = hoy;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.pos_pasar_a_manana(bigint) from public, anon;
grant execute on function public.pos_pasar_a_manana(bigint) to authenticated;

-- ===== 079 Roscas de Reyes (categoria rosca) =====
-- 079: Roscas de Reyes como producto que se puede agendar (categoria 'rosca' en pedidos).
-- Precios gobernados aquí. Para dejar de ofrecerlas, borra los renglones (el botón Rosca desaparece solo).
create table if not exists roscas (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  nombre text not null unique,
  precio numeric not null default 0
);
alter table roscas enable row level security;
drop policy if exists "catalogo lectura roscas" on roscas;
create policy "catalogo lectura roscas" on roscas for select to authenticated using (true);
insert into roscas (nombre, precio) values ('vainilla', 650), ('zanahoria', 650)
on conflict (nombre) do update set precio = excluded.precio;

-- ===== 080 Roscas: zanahoria -> naranja =====
-- 080: las roscas son de naranja y vainilla (no zanahoria)
update roscas set nombre = 'naranja' where nombre = 'zanahoria';

-- ===== 081 Topper Happy New Year =====
-- 081: topper Happy New Year en Velas y toppers del punto de venta
insert into velas (nombre, precio, orden) select 'Topper Happy New Year', 150, 10 where not exists (select 1 from velas where nombre = 'Topper Happy New Year');
