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
