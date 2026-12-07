-- 066 (2026-12-07) Datos: copias del mismo comprobante (misma clave de rastreo) que ya está confirmado en otro registro
-- salen de "Pendientes por verificar" con estado 'repetida' (no cuentan como pago). Desde ahora la función bright-task lo hace sola.
with c as (select p.id, (select min(t2.id) from transferencias t2 where t2.id<>p.id and t2.estado='liquidada' and t2.clave_rastreo=p.clave_rastreo) conf
  from transferencias p where p.estado in ('no_encontrada','manual') and p.pedido_id is null and p.venta_id is null)
update transferencias t set estado='repetida', revisado_at=now(),
  detalle='Es el mismo comprobante que ya está confirmado (registro '||c.conf||'). Se quita de pendientes.'
from c where c.id=t.id and c.conf is not null;
