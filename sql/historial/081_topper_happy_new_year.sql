-- 081: topper Happy New Year en Velas y toppers del punto de venta
insert into velas (nombre, precio, orden) select 'Topper Happy New Year', 150, 10 where not exists (select 1 from velas where nombre = 'Topper Happy New Year');
