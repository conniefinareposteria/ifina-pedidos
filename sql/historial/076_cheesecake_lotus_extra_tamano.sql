-- 076 · Cheesecake mini (catálogo) y sabor Lotus con precio extra por tamaño (17-dic-2026)
insert into tamanos_pastel (tamano, precio, personas) select 'cheesecake_mini', 450, 6 where not exists (select 1 from tamanos_pastel where tamano='cheesecake_mini');
alter table sabores_pasteles add column if not exists extra_tamano jsonb;
comment on column sabores_pasteles.extra_tamano is 'Precio extra de este sabor por tamaño, ej. {"cheesecake_mini":50,"cheesecake":100}';
insert into sabores_pasteles (nombre, incluye_corona, descripcion, pan, betun, extra_tamano)
select 'cc_lotus', false, 'Lotus', 'Cheesecake', null, '{"cheesecake_mini":50,"cheesecake":100}'::jsonb
where not exists (select 1 from sabores_pasteles where nombre = 'cc_lotus');
