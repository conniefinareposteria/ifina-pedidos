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
