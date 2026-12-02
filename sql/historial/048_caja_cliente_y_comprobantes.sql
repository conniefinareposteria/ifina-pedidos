-- 048: (1) Buscar cliente por teléfono en la caja, aunque esté guardado con espacios, guiones o +52. (2) Guardar comprobantes.
-- Solo personal. Se puede correr más de una vez sin riesgo.
create or replace function buscar_cliente_tel(p_tel text) returns setof clientes
language plpgsql stable security definer set search_path = public as $$
begin
  if not es_personal() then raise exception 'Sin permiso'; end if;
  if tel10(p_tel) is null or length(tel10(p_tel)) < 10 then return; end if;
  return query select * from clientes where tel10(telefono) = tel10(p_tel) order by (user_id is not null) desc, id limit 5;
end $$;
grant execute on function buscar_cliente_tel(text) to authenticated;

-- ---------- Comprobantes guardados ----------
-- Toda foto/PDF de comprobante que se sube (caja, pedidos o liga del cliente) se guarda en una carpeta PRIVADA,
-- para poder revisarla a mano siempre. Solo el personal puede verlas (con liga temporal); la función bright-task las sube.
insert into storage.buckets (id, name, public) values ('comprobantes', 'comprobantes', false) on conflict (id) do nothing;
drop policy if exists "comprobantes ver personal" on storage.objects;
create policy "comprobantes ver personal" on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and es_personal());

alter table transferencias add column if not exists archivos text[] not null default '{}';
