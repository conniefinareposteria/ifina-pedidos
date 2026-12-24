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
