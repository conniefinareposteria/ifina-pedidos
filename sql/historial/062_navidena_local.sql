-- ===== 062: decoración navideña en el local (mini y chico, $75). Precio gobernado aquí. =====
insert into extras_temporada (clave, nombre, tamano, precio, hasta)
select 'navidena_local', 'Decoración navideña (local)', t, 75, '2026-12-25' from unnest(array['mini','chico']) t
where not exists (select 1 from extras_temporada where clave='navidena_local' and tamano=t);
