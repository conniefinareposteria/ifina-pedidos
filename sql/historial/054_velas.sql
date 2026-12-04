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
