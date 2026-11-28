-- ===== 045 Liga de pago por WhatsApp + una transferencia solo se usa una vez =====
-- · pago_ligas: la liga que se le manda al cliente para que suba su comprobante (una por folio).
-- · avisos: avisos dentro del sistema para quien mandó la liga (pago recibido / revisar a mano).
-- · Una transferencia (clave de rastreo) solo puede quedar ligada a UN pago, en todo el sistema.
-- Se puede volver a correr sin riesgo.

-- 1) Ligas de pago
--    tipo 'pedido': la liga de un folio (el cliente puede pagar todo o una parte).
--    tipo 'venta':  cobro en caja; el cliente paga el monto EXACTO, de hoy; la caja ve "Sí llegó" sin recargar.
create table if not exists pago_ligas (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  token text not null unique,
  tipo text not null default 'pedido' check (tipo in ('pedido','venta')),
  folio bigint,                             -- tipo pedido
  monto numeric check (monto is null or monto > 0),   -- tipo venta: lo que tiene que pagar
  detalle jsonb,                            -- tipo venta: lo que está comprando [{descripcion, precio}]
  telefono text,
  creada_por uuid default auth.uid() references auth.users(id),
  intentos int not null default 0,          -- comprobantes subidos con esta liga (tope para evitar abuso)
  activa boolean not null default true,
  estado text not null default 'pendiente' check (estado in ('pendiente','pagada','revisar')),
  transferencia_id bigint,                  -- la transferencia con la que se pagó (tipo venta)
  check (tipo <> 'pedido' or folio is not null),
  check (tipo <> 'venta' or monto is not null)
);
create index if not exists pago_ligas_folio on pago_ligas (folio);
alter table pago_ligas enable row level security;
drop policy if exists "pago ligas equipo" on pago_ligas;
create policy "pago ligas equipo" on pago_ligas for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')));

alter table transferencias add column if not exists liga_id bigint references pago_ligas(id) on delete set null;
-- A cuál de las cuentas del negocio llegó (la principal o una de CLABES_EXTRA)
alter table transferencias add column if not exists cuenta_destino text;
do $$ begin
  alter table pago_ligas add constraint pago_ligas_transferencia_fk foreign key (transferencia_id) references transferencias(id) on delete set null;
exception when duplicate_object then null; end $$;

-- 2) Avisos para quien mandó la liga
create table if not exists avisos (
  id bigint generated always as identity primary key,
  created_at timestamptz default now(),
  para uuid not null references auth.users(id) on delete cascade,
  tipo text not null default 'info' check (tipo in ('info','revisar')),
  texto text not null,
  folio bigint,
  transferencia_id bigint references transferencias(id) on delete set null,
  visto boolean not null default false
);
create index if not exists avisos_para on avisos (para, visto);
alter table avisos enable row level security;
drop policy if exists "avisos propios ver" on avisos;
drop policy if exists "avisos propios marcar" on avisos;
create policy "avisos propios ver" on avisos for select to authenticated using (para = auth.uid());
create policy "avisos propios marcar" on avisos for update to authenticated using (para = auth.uid()) with check (para = auth.uid());

-- 3) Una transferencia, un solo uso (candado en la base, además del aviso en pantalla)
create unique index if not exists transferencias_un_solo_uso on transferencias (clave_rastreo)
  where clave_rastreo is not null and (pedido_id is not null or venta_id is not null);

create or replace function vincular_transferencia(p_id bigint, p_pedido_id bigint default null, p_venta_id bigint default null, p_folio bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_pedido bigint := p_pedido_id; t transferencias;
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','colaborador')) then
    raise exception 'Sin permiso';
  end if;
  if v_pedido is null and p_folio is not null then
    select min(id) into v_pedido from pedidos where folio = p_folio;
  end if;
  select * into t from transferencias where id = p_id;
  if (t.pedido_id is not null and t.pedido_id is distinct from v_pedido) or (t.venta_id is not null and t.venta_id is distinct from p_venta_id) then
    raise exception 'Este comprobante ya se usó en otro pago';
  end if;
  update transferencias
     set pedido_id = coalesce(v_pedido, pedido_id),
         venta_id  = coalesce(p_venta_id, venta_id)
   where id = p_id;
end $$;
revoke execute on function vincular_transferencia(bigint, bigint, bigint, bigint) from public, anon;
grant execute on function vincular_transferencia(bigint, bigint, bigint, bigint) to authenticated;

-- 4) Registrar un pago de transferencia a un folio (si el folio tiene varios productos, se reparte en orden)
create or replace function registrar_pago_folio(p_folio bigint, p_monto numeric, p_transferencia bigint)
returns bigint language plpgsql security definer set search_path = public as $$
declare r record; resto numeric := p_monto; falta numeric; v_primero bigint; v_ultimo bigint; pone numeric;
begin
  if p_monto is null or p_monto <= 0 then raise exception 'Monto inválido'; end if;
  for r in select * from pedidos where folio = p_folio order by id loop
    v_primero := coalesce(v_primero, r.id); v_ultimo := r.id;
    falta := greatest(0, coalesce(r.precio,0) - coalesce(r.anticipo,0) - coalesce(r.pago_entrega,0) - coalesce(r.descuento_entrega,0)
      - (select coalesce(sum((x->>'monto')::numeric),0) from jsonb_array_elements(coalesce(r.pagos,'[]'::jsonb)) x));
    pone := least(resto, falta);
    if pone > 0 then
      update pedidos set pagos = coalesce(pagos,'[]'::jsonb) || jsonb_build_array(jsonb_build_object('monto', pone, 'metodo', 'transferencia', 'fecha', now(), 'origen', 'liga'))
       where id = r.id;
      resto := resto - pone;
    end if;
  end loop;
  if v_primero is null then raise exception 'No existe el folio'; end if;
  -- Si pagó de más, el sobrante queda en el último producto (se ve como pagado de más)
  if resto > 0 then
    update pedidos set pagos = coalesce(pagos,'[]'::jsonb) || jsonb_build_array(jsonb_build_object('monto', resto, 'metodo', 'transferencia', 'fecha', now(), 'origen', 'liga'))
     where id = v_ultimo;
  end if;
  update transferencias set pedido_id = v_primero where id = p_transferencia;
  return v_primero;
end $$;
revoke execute on function registrar_pago_folio(bigint, numeric, bigint) from public, anon, authenticated;
grant execute on function registrar_pago_folio(bigint, numeric, bigint) to service_role;

-- 5) Confirmar a mano una transferencia que llegó por liga y quedó en "Revisar" (Banorte a Banorte, o de antes del pedido)
--    El aviso le llega a quien mandó la liga y a la directora; el primero que decide lo cierra para los dos.
create or replace function confirmar_aviso_transferencia(p_aviso bigint, p_llego boolean)
returns text language plpgsql security definer set search_path = public as $$
declare a avisos; t transferencias;
begin
  select * into a from avisos where id = p_aviso and para = auth.uid();
  if a.id is null then raise exception 'Aviso no encontrado'; end if;
  if a.tipo = 'revisar' and a.transferencia_id is not null then
    select * into t from transferencias where id = a.transferencia_id;
    if t.pedido_id is not null or t.venta_id is not null then
      -- Ya lo resolvió otra persona (o ya se usó): solo se cierran los avisos
      update avisos set visto = true where transferencia_id = t.id;
      return 'ya';
    end if;
    if p_llego then
      if t.monto is null or t.monto <= 0 then raise exception 'El comprobante no tiene monto; regístralo con Ingresar monto pagado'; end if;
      perform registrar_pago_folio(a.folio, t.monto, t.id);
      update transferencias set estado = 'liquidada', detalle = 'Confirmada a mano.', revisado_at = now() where id = t.id;
    else
      update transferencias set detalle = 'Se revisó a mano: no se aceptó.', revisado_at = now() where id = t.id;
    end if;
    update avisos set visto = true where transferencia_id = t.id;
  end if;
  update avisos set visto = true where id = p_aviso;
  return 'ok';
end $$;
revoke execute on function confirmar_aviso_transferencia(bigint, boolean) from public, anon;
grant execute on function confirmar_aviso_transferencia(bigint, boolean) to authenticated;
