-- 068 (2026-12-08) Envíos de producción al local.
-- Producción marca en Por hacer lo que se llevó (pasteles, cupcakes, cuchareables, panqués) y queda "enviado".
-- En el local (punto de venta) lo confirman con "Sí llegó" (con la cantidad que de verdad llegó) o "No llegó".
-- Al confirmar, se suma solo como entrada (IN) del día en el Cierre diario.
-- "Se regresó a arreglar" (pastel roto): se resta de la entrada del día (no es venta ni merma) y producción lo ve para mandarlo otra vez.
create table if not exists envios_local (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  fecha date not null,
  cat text not null check (cat in ('pasteles','cupcakes','individuales','panques')),
  producto text not null,
  tam text not null default '',
  cantidad numeric not null check (cantidad > 0),
  estado text not null default 'enviado' check (estado in ('enviado','recibido','rechazado','regresado','arreglado')),
  recibido numeric,
  enviado_por uuid references auth.users(id),
  recibido_por uuid references auth.users(id),
  recibido_at timestamptz,
  nota text
);
create index if not exists envios_local_fecha on envios_local (fecha);
alter table envios_local enable row level security;
drop policy if exists "envios ver" on envios_local;
create policy "envios ver" on envios_local for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')));
drop policy if exists "envios produccion" on envios_local;
create policy "envios produccion" on envios_local for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')));

-- Suma (o resta) a la entrada IN del día en cierres_dia
create or replace function cierre_sumar_in(p_cat text, p_prod text, p_tam text, p_cant numeric) returns void
language plpgsql security definer set search_path = public as $$
declare v_fecha date := (now() at time zone 'America/Mazatlan')::date; v_cerrado boolean; v_json jsonb; v_item jsonb; v_in numeric;
begin
  if p_cat not in ('pasteles','cupcakes','individuales','panques') then raise exception 'Categoría no válida'; end if;
  insert into cierres_dia (fecha) values (v_fecha) on conflict (fecha) do nothing;
  execute format('select %I, cerrado from cierres_dia where fecha = $1 for update', p_cat) into v_json, v_cerrado using v_fecha;
  if coalesce(v_cerrado, false) then raise exception 'El día ya está cerrado'; end if;
  v_json := coalesce(v_json, '{}'::jsonb);
  if p_cat = 'pasteles' then
    v_item := coalesce(v_json -> p_prod -> p_tam, '{}'::jsonb);
    v_in := coalesce(nullif(v_item ->> 'in', '')::numeric, 0) + p_cant;
    v_json := jsonb_set(v_json, array[p_prod], coalesce(v_json -> p_prod, '{}'::jsonb) || jsonb_build_object(p_tam, v_item || jsonb_build_object('in', v_in)));
  else
    v_item := coalesce(v_json -> p_prod, '{}'::jsonb);
    v_in := coalesce(nullif(v_item ->> 'in', '')::numeric, 0) + p_cant;
    v_json := jsonb_set(v_json, array[p_prod], v_item || jsonb_build_object('in', v_in));
  end if;
  execute format('update cierres_dia set %I = $1 where fecha = $2', p_cat) using v_json, v_fecha;
end $$;
revoke all on function cierre_sumar_in(text, text, text, numeric) from public, anon, authenticated;

create or replace function envio_recibir(p_id bigint, p_cantidad numeric) returns void
language plpgsql security definer set search_path = public as $$
declare e envios_local;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_cantidad is null or p_cantidad < 0 then raise exception 'Cantidad no válida'; end if;
  select * into e from envios_local where id = p_id for update;
  if e.id is null or e.estado <> 'enviado' then raise exception 'Este envío ya se había contestado'; end if;
  update envios_local set estado = case when p_cantidad = 0 then 'rechazado' else 'recibido' end, recibido = p_cantidad,
    recibido_por = auth.uid(), recibido_at = now() where id = p_id;
  if p_cantidad > 0 then perform cierre_sumar_in(e.cat, e.producto, e.tam, p_cantidad); end if;
end $$;
grant execute on function envio_recibir(bigint, numeric) to authenticated;

create or replace function pastel_regresar(p_prod text, p_tam text, p_cant numeric, p_nota text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion','colaborador')) then raise exception 'Sin permiso'; end if;
  if p_cant is null or p_cant <= 0 then raise exception 'Cantidad no válida'; end if;
  if p_tam not in ('mini','chico') then raise exception 'Tamaño no válido'; end if;
  insert into envios_local (fecha, cat, producto, tam, cantidad, estado, enviado_por, nota)
    values ((now() at time zone 'America/Mazatlan')::date, 'pasteles', p_prod, p_tam, p_cant, 'regresado', auth.uid(), p_nota);
  perform cierre_sumar_in('pasteles', p_prod, p_tam, -p_cant);
end $$;
grant execute on function pastel_regresar(text, text, numeric, text) to authenticated;
