-- 071 (2026-12-12) Entregar (o registrar) con una transferencia que todavía no se confirma.
-- El pedido NO queda pagado: la transferencia se liga al pedido como "pago pendiente" y el pedido muestra
-- "Transferencia por confirmar $X". Cuando la transferencia se confirma (Banxico o "Ya llegó"), el pago se registra solo.
alter table transferencias add column if not exists pago_pendiente boolean not null default false;
alter table pedidos add column if not exists transf_pendiente numeric not null default 0;

-- Registra el pago de una transferencia ya confirmada en su pedido (todo el folio) y quita el "por confirmar"
create or replace function aplicar_transferencia_pendiente(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare t transferencias; v_folio bigint; v_monto numeric;
begin
  select * into t from transferencias where id = p_id for update;
  if t.id is null or not t.pago_pendiente or t.estado <> 'liquidada' or t.pedido_id is null then return; end if;
  v_monto := coalesce(t.monto, 0);
  update transferencias set pago_pendiente = false where id = t.id;
  update pedidos set transf_pendiente = greatest(0, transf_pendiente - v_monto) where id = t.pedido_id;
  if v_monto <= 0 then return; end if;
  select folio into v_folio from pedidos where id = t.pedido_id;
  if v_folio is not null then
    perform registrar_pago_folio(v_folio, v_monto, t.id);
  else
    update pedidos set pagos = coalesce(pagos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('monto', v_monto, 'metodo', 'transferencia', 'fecha', now(), 'origen', 'transferencia confirmada'))
      where id = t.pedido_id;
  end if;
end $$;
revoke all on function aplicar_transferencia_pendiente(bigint) from public, anon, authenticated;

create or replace function trg_transferencia_confirmada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.estado = 'liquidada' and new.pago_pendiente and new.pedido_id is not null then
    perform aplicar_transferencia_pendiente(new.id);
  end if;
  return null;
end $$;
drop trigger if exists transferencia_confirmada on transferencias;
create trigger transferencia_confirmada after update of estado on transferencias
  for each row when (new.estado = 'liquidada' and old.estado is distinct from 'liquidada') execute function trg_transferencia_confirmada();

-- Desde el punto de venta o Pedidos: deja la transferencia (sin confirmar) como pago pendiente del pedido.
-- p_entregar: además marca los pedidos como entregados (sin dar por pagado lo que falta).
create or replace function pedido_pago_pendiente(p_pedidos bigint[], p_transferencia bigint, p_monto numeric, p_entregar boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare t transferencias; v_monto numeric;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_pedidos is null or array_length(p_pedidos, 1) is null then raise exception 'Falta el pedido'; end if;
  if p_entregar then
    if exists (select 1 from pedidos where id = any(p_pedidos) and entregado) then raise exception 'Uno de los pedidos ya estaba entregado'; end if;
    update pedidos set entregado = true, entregado_at = now() where id = any(p_pedidos);
  end if;
  if p_transferencia is null then return; end if;
  select * into t from transferencias where id = p_transferencia for update;
  if t.id is null then raise exception 'No se encontró la transferencia'; end if;
  if t.estado = 'otra_cuenta' then raise exception 'El comprobante es a otra cuenta'; end if;
  if t.venta_id is not null or (t.pedido_id is not null and t.pedido_id <> all(p_pedidos)) then raise exception 'Este comprobante ya se usó en otro pago'; end if;
  v_monto := coalesce(t.monto, p_monto, 0);
  update transferencias set pedido_id = p_pedidos[1], pago_pendiente = true, monto = coalesce(monto, p_monto) where id = t.id;
  update pedidos set transf_pendiente = transf_pendiente + v_monto where id = p_pedidos[1];
  if t.estado = 'liquidada' then perform aplicar_transferencia_pendiente(t.id); end if;
end $$;
grant execute on function pedido_pago_pendiente(bigint[], bigint, numeric, boolean) to authenticated;
