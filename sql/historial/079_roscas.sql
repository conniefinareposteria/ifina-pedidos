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
