-- 061: Facturas con perfil de Contadores, constancia leída con IA y envío de la factura por correo.
--  · Perfil "contador": solo ve la pestaña Facturas (por hacer / enviadas). No ve ventas ni nada más.
--  · El cliente puede subir su constancia de situación fiscal (opcional): la IA llena los campos, el cliente
--    confirma y el archivo se guarda en la carpeta privada "facturas" (constancias/<cliente>/...).
--  · El contador sube el XML y el PDF de la factura (cfdi/<solicitud>/...). Luego se le manda al cliente por correo.
--  · Estados: pendiente → hecha (archivos subidos) → enviada (correo mandado). cancelada libera los folios.
-- Se puede correr más de una vez.

-- 1) Perfil contador
alter table perfiles drop constraint if exists rol_valido;
alter table perfiles add constraint rol_valido check (rol in ('director','colaborador','produccion','repartidor','contador'));
create or replace function es_facturacion() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','contador'));
$$;
revoke execute on function es_facturacion() from public, anon;
grant execute on function es_facturacion() to authenticated;

-- 2) Solicitudes: estado "enviada", archivos de la factura y datos del correo
alter table facturas_solicitudes drop constraint if exists facturas_solicitudes_estado_check;
alter table facturas_solicitudes add constraint facturas_solicitudes_estado_check check (estado in ('pendiente','hecha','enviada','cancelada'));
alter table facturas_solicitudes add column if not exists archivos jsonb;          -- {xml, pdf, otros:[...]} rutas en la carpeta "facturas"
alter table facturas_solicitudes add column if not exists uuid_fiscal text;        -- folio fiscal (sale del XML)
alter table facturas_solicitudes add column if not exists enviada_at timestamptz;
alter table facturas_solicitudes add column if not exists enviada_a text;
alter table facturas_solicitudes add column if not exists envio_error text;

drop policy if exists "facturas ver director" on facturas_solicitudes;
drop policy if exists "facturas ver facturacion" on facturas_solicitudes;
create policy "facturas ver facturacion" on facturas_solicitudes for select to authenticated using (es_facturacion());

-- 3) Carpeta privada "facturas"
insert into storage.buckets (id, name, public) values ('facturas', 'facturas', false) on conflict (id) do nothing;
drop policy if exists "facturas ver" on storage.objects;
create policy "facturas ver" on storage.objects for select to authenticated using (bucket_id = 'facturas' and es_facturacion());
drop policy if exists "facturas subir cfdi" on storage.objects;
create policy "facturas subir cfdi" on storage.objects for insert to authenticated with check (bucket_id = 'facturas' and name like 'cfdi/%' and es_facturacion());
drop policy if exists "facturas borrar cfdi" on storage.objects;
create policy "facturas borrar cfdi" on storage.objects for delete to authenticated using (bucket_id = 'facturas' and name like 'cfdi/%' and es_facturacion());

-- 4) Marcar (directora o contador)
create or replace function factura_marcar(p_id bigint, p_estado text, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not es_facturacion() then raise exception 'Sin permiso'; end if;
  if p_estado not in ('pendiente','hecha','cancelada') then raise exception 'Estado no válido'; end if;
  if exists (select 1 from facturas_solicitudes where id = p_id and estado = 'cancelada') then raise exception 'Esa solicitud ya está cancelada.'; end if;
  update facturas_solicitudes set estado = p_estado,
    hecha_at = case when p_estado = 'hecha' then coalesce(hecha_at, now()) when p_estado = 'pendiente' then null else hecha_at end,
    hecha_por = case when p_estado = 'hecha' then coalesce(hecha_por, auth.uid()) when p_estado = 'pendiente' then null else hecha_por end,
    nota = coalesce(p_nota, nota)
  where id = p_id;
  if p_estado = 'cancelada' then delete from facturas_conceptos where solicitud_id = p_id; end if;
end $$;
revoke execute on function factura_marcar(bigint, text, text) from public, anon;
grant execute on function factura_marcar(bigint, text, text) to authenticated;

-- 5) El contador sube los archivos de la factura → queda "hecha" (lista para mandar al cliente)
create or replace function factura_archivos(p_id bigint, p_archivos jsonb, p_uuid text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_estado text;
begin
  if not es_facturacion() then raise exception 'Sin permiso'; end if;
  select estado into v_estado from facturas_solicitudes where id = p_id;
  if v_estado is null then raise exception 'No se encontró la solicitud.'; end if;
  if v_estado = 'cancelada' then raise exception 'Esa solicitud está cancelada.'; end if;
  if coalesce(p_archivos->>'xml', '') = '' and coalesce(p_archivos->>'pdf', '') = '' then raise exception 'Sube por lo menos el XML o el PDF.'; end if;
  if coalesce(p_archivos->>'xml', 'cfdi/' || p_id || '/') not like 'cfdi/' || p_id || '/%'
     or coalesce(p_archivos->>'pdf', 'cfdi/' || p_id || '/') not like 'cfdi/' || p_id || '/%' then raise exception 'Archivos no válidos.'; end if;
  update facturas_solicitudes set archivos = p_archivos, uuid_fiscal = nullif(upper(trim(coalesce(p_uuid, ''))), ''),
    estado = case when estado = 'enviada' then 'enviada' else 'hecha' end,
    hecha_at = coalesce(hecha_at, now()), hecha_por = coalesce(hecha_por, auth.uid())
  where id = p_id;
end $$;
revoke execute on function factura_archivos(bigint, jsonb, text) from public, anon;
grant execute on function factura_archivos(bigint, jsonb, text) to authenticated;

-- 6) Datos fiscales: además guarda la constancia (si la subió) y que el cliente confirmó lo que leyó la IA
create or replace function mi_fiscal_guardar(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id bigint; v jsonb; v_const text;
begin
  select id into v_id from clientes where user_id = auth.uid();
  if v_id is null then raise exception 'Cuenta no encontrada'; end if;
  v_const := nullif(trim(coalesce(p->>'constancia', '')), '');
  if v_const is not null and v_const not like 'constancias/' || v_id || '/%' then v_const := null; end if;
  v := jsonb_build_object(
    'rfc', upper(regexp_replace(coalesce(p->>'rfc', ''), '\s', '', 'g')),
    'razon_social', upper(trim(regexp_replace(coalesce(p->>'razon_social', ''), '\s+', ' ', 'g'))),
    'cp', regexp_replace(coalesce(p->>'cp', ''), '\D', '', 'g'),
    'regimen', trim(coalesce(p->>'regimen', '')),
    'uso_cfdi', trim(coalesce(p->>'uso_cfdi', '')),
    'correo', lower(trim(coalesce(p->>'correo', ''))));
  if v_const is not null then v := v || jsonb_build_object('constancia', v_const, 'constancia_at', now()); end if;
  if v->>'rfc' !~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$' then raise exception 'El RFC no es válido. Revisa que tenga 12 o 13 caracteres.'; end if;
  if length(v->>'razon_social') < 3 then raise exception 'Escribe tu nombre o razón social.'; end if;
  if v->>'cp' !~ '^[0-9]{5}$' then raise exception 'El código postal debe tener 5 números.'; end if;
  if v->>'regimen' !~ '^[0-9]{3}$' then raise exception 'Escoge tu régimen fiscal.'; end if;
  if v->>'uso_cfdi' !~ '^[A-Z][0-9]{2}$' then raise exception 'Escoge el uso de la factura.'; end if;
  if v->>'correo' !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Escribe un correo válido para mandarte la factura.'; end if;
  if length(v::text) > 2000 then raise exception 'Los datos son demasiado largos.'; end if;
  -- Si no subió constancia nueva, se queda la que ya tenía
  update clientes set fiscal = case when v_const is null and fiscal ? 'constancia'
      then v || jsonb_build_object('constancia', fiscal->'constancia', 'constancia_at', fiscal->'constancia_at') else v end
  where id = v_id returning fiscal into v;
  return v;
end $$;
revoke execute on function mi_fiscal_guardar(jsonb) from public, anon;
grant execute on function mi_fiscal_guardar(jsonb) to authenticated;
