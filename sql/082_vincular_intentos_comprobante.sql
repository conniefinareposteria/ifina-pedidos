-- 082: Al guardar un pago con comprobante, los intentos anteriores de la MISMA foto se ligan a ese mismo pago.
-- Antes: cada vez que se subía la foto otra vez (no se leyó bien, se cambió, se recargó la página) se creaba otro
-- registro en transferencias, y al guardar solo se ligaba el último. Los anteriores quedaban sin pedido ni venta.
-- Ahora: al ligar el comprobante, los intentos anteriores (misma persona, últimos 90 minutos, mismo monto o misma
-- clave de rastreo, sin ligar y sin confirmar) se ligan al mismo pedido/venta y se marcan "repetida"
-- (no cuentan dos veces y ya no salen en Pendientes por verificar).
-- No registra pagos ni cambia montos. Se puede volver a correr sin riesgo.

create or replace function vincular_transferencia(p_id bigint, p_pedido_id bigint default null, p_venta_id bigint default null, p_folio bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_pedido bigint := p_pedido_id; t transferencias; v_folio bigint;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')) then
    raise exception 'Sin permiso';
  end if;
  if v_pedido is null and p_folio is not null then
    select min(id) into v_pedido from pedidos where folio = p_folio;
  end if;
  if v_pedido is null and p_venta_id is null then
    raise exception 'No se encontró el pedido o la venta para ligar el comprobante';
  end if;
  select * into t from transferencias where id = p_id;
  if (t.pedido_id is not null and t.pedido_id is distinct from v_pedido) or (t.venta_id is not null and t.venta_id is distinct from p_venta_id) then
    raise exception 'Este comprobante ya se usó en otro pago';
  end if;
  update transferencias
     set pedido_id = coalesce(v_pedido, pedido_id),
         venta_id  = coalesce(p_venta_id, venta_id)
   where id = p_id;

  -- Intentos anteriores de la misma foto para este mismo pago
  select folio into v_folio from pedidos where id = v_pedido;
  update transferencias o
     set pedido_id   = v_pedido,
         venta_id    = p_venta_id,
         estado      = 'repetida',
         revisado_at = now(),
         detalle     = 'Intento anterior del mismo pago (' || coalesce('pedido P-' || v_folio, 'venta L-' || p_venta_id, 'registro ' || p_id)
                       || ', que ya tiene su comprobante en el registro ' || p_id || '). Se quita de pendientes.'
   where o.id <> p_id
     and o.pedido_id is null and o.venta_id is null and o.liga_id is null
     and o.estado in ('manual', 'no_encontrada')
     and t.subido_por is not null and o.subido_por = t.subido_por
     and o.created_at between t.created_at - interval '90 minutes' and t.created_at
     and ((nullif(t.clave_rastreo, '') is not null and o.clave_rastreo = t.clave_rastreo)
          or (t.monto is not null and o.monto = t.monto));
end $$;
revoke execute on function vincular_transferencia(bigint, bigint, bigint, bigint) from public, anon;
grant execute on function vincular_transferencia(bigint, bigint, bigint, bigint) to authenticated;
