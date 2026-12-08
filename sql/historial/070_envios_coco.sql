-- 070 (2026-12-08) Cupcakes de coco = especial con coco arriba (el coco se pone en el local).
-- Producción manda todo como Especial; al confirmar en el local se dice cuántos llevan coco y esos entran como "Coco".
alter table envios_local add column if not exists detalle jsonb not null default '{}'::jsonb;
drop function if exists envio_recibir(bigint, numeric);
create or replace function envio_recibir(p_id bigint, p_cantidad numeric, p_coco numeric default 0) returns void
language plpgsql security definer set search_path = public as $$
declare e envios_local; v_coco numeric := 0;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'Cantidad no válida'; end if;
  select * into e from envios_local where id = p_id for update;
  if e.id is null or e.estado <> 'enviado' then raise exception 'Este envío ya se había contestado'; end if;
  if e.cat = 'cupcakes' and e.producto = 'Especial' then v_coco := greatest(0, least(coalesce(p_coco, 0), p_cantidad)); end if;
  update envios_local set estado = case when p_cantidad = 0 then 'rechazado' else 'recibido' end, recibido = p_cantidad,
    recibido_por = auth.uid(), recibido_at = now(),
    detalle = detalle || case when v_coco > 0 then jsonb_build_object('coco_recibido', v_coco) else '{}'::jsonb end
    where id = p_id;
  if p_cantidad - v_coco > 0 then perform cierre_sumar_in(e.cat, e.producto, e.tam, p_cantidad - v_coco); end if;
  if v_coco > 0 then perform cierre_sumar_in('cupcakes', 'Coco', '', v_coco); end if;
end $$;
grant execute on function envio_recibir(bigint, numeric, numeric) to authenticated;
