-- 058: la directora puede confirmar a mano una transferencia que Banxico no puede revisar
-- (ej. Banorte → Banorte, que no pasa por SPEI) después de verla en la app del banco.
create or replace function transferencia_confirmar_mano(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director') then raise exception 'Sin permiso'; end if;
  update transferencias set estado = 'liquidada', revisado_at = now(),
    detalle = 'Confirmada a mano por la directora (revisada en la app del banco).'
  where id = p_id and estado <> 'liquidada';
end $$;
revoke execute on function transferencia_confirmar_mano(bigint) from public, anon;
grant execute on function transferencia_confirmar_mano(bigint) to authenticated;
