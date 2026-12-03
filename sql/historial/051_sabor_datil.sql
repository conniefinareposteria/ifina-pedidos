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
