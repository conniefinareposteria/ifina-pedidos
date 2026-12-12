-- 075 · Auditoría (12-dic-2026)
-- 1) El perfil de Contadores deja de contar como "personal" (solo ve Facturas; no puede registrar ventas, canjear premios, ver clientes ni comprobantes).
create or replace function es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol not in ('repartidor','contador'));
$$;

-- 2) Directora: marcar como entregados los pedidos de días pasados que YA están pagados completos.
--    Los que tienen saldo pendiente NO se tocan (siguen apareciendo como pendientes de pago).
--    entregado_at = su fecha de entrega (no hoy), para no mover nada en reportes.
create or replace function pedidos_marcar_entregados_pagados() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  update pedidos p set entregado = true, entregado_at = coalesce(p.entregado_at, p.fecha_entrega)
  where not coalesce(p.entregado, false)
    and p.fecha_entrega < date_trunc('day', now() at time zone 'America/Mazatlan') at time zone 'America/Mazatlan'
    and coalesce(p.precio,0) + pedido_domicilio(p) - coalesce(p.anticipo,0) - coalesce(p.pago_entrega,0) - coalesce(p.descuento_entrega,0)
        - (select coalesce(sum((x->>'monto')::numeric),0) from jsonb_array_elements(coalesce(p.pagos,'[]'::jsonb)) x) <= 0.009
    and coalesce(p.transf_pendiente,0) <= 0;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function pedidos_marcar_entregados_pagados() from public, anon;
grant execute on function pedidos_marcar_entregados_pagados() to authenticated;
