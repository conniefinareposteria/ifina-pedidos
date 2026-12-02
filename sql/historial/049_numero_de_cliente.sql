-- 049: Número de cliente (1, 2, 3…) para identificarlo en la caja y en "Mi cuenta".
-- A los que ya existen se les asigna en el orden en que se registraron; los nuevos toman el siguiente solo.
-- Se puede correr más de una vez sin riesgo.
alter table clientes add column if not exists numero bigint;
create sequence if not exists clientes_numero_seq;
with s as (
  select id, row_number() over (order by created_at nulls first, id) + (select coalesce(max(numero), 0) from clientes) as n
  from clientes where numero is null
)
update clientes c set numero = s.n from s where c.id = s.id;
select setval('clientes_numero_seq', (select coalesce(max(numero), 0) + 1 from clientes), false);
alter table clientes alter column numero set default nextval('clientes_numero_seq');
create unique index if not exists clientes_numero_uq on clientes (numero);

-- La caja busca por teléfono (10 dígitos) o por número de cliente
create or replace function buscar_cliente_tel(p_tel text) returns setof clientes
language plpgsql stable security definer set search_path = public as $$
declare d text := regexp_replace(coalesce(p_tel, ''), '\D', '', 'g');
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  if length(d) between 1 and 6 then
    return query select * from clientes where numero = d::bigint limit 1;
  elsif length(d) >= 10 then
    return query select * from clientes where tel10(telefono) = tel10(d) order by (user_id is not null) desc, id limit 5;
  end if;
end $$;
grant execute on function buscar_cliente_tel(text) to authenticated;

-- "Mi cuenta" muestra su número de cliente
create or replace function mi_cuenta() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cliente clientes; v_ids bigint[];
begin
  select * into v_cliente from clientes where user_id = auth.uid();
  if v_cliente.id is null then raise exception 'Cuenta no encontrada'; end if;
  v_ids := clientes_de_la_persona(v_cliente.id);
  return jsonb_build_object(
    'nombre', trim(coalesce(v_cliente.nombre, '') || ' ' || coalesce(v_cliente.apellido, '')),
    'numero', v_cliente.numero,
    'tarjeta', tarjeta_de(v_cliente.id),
    'pedidos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'folio', p.folio, 'categoria', p.categoria, 'tamano_o_sabor', p.tamano_o_sabor, 'sabor', p.sabor,
        'fecha_entrega', p.fecha_entrega, 'entrega', p.entrega, 'precio', p.precio,
        'pagado', coalesce(p.anticipo, 0) + coalesce(p.pago_entrega, 0) + coalesce(p.descuento_entrega, 0)
          + (select coalesce(sum((x->>'monto')::numeric), 0) from jsonb_array_elements(coalesce(p.pagos, '[]'::jsonb)) x),
        'entregado', coalesce(p.entregado, false)) order by p.fecha_entrega desc), '[]'::jsonb)
      from pedidos p
      where p.cliente_id = any(v_ids) or (tel10(p.telefono) is not null and tel10(p.telefono) = tel10(v_cliente.telefono))
    ),
    'compras_mostrador', (
      select coalesce(jsonb_agg(jsonb_build_object('folio', v.id, 'fecha', v.fecha, 'total', v.total) order by v.fecha desc), '[]'::jsonb)
      from ventas v where v.cliente_id = any(v_ids)
    )
  );
end $$;
