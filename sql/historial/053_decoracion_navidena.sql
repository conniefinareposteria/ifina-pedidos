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
