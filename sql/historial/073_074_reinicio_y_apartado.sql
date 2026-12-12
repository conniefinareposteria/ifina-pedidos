-- 073 (2026-12-12) inventario_reinicio(cat, desde): "borrón y cuenta nueva" de una sección del inventario.
--   Se aplicó a 'coronas' el 12 dic 2026 ~16:25: desde ese momento coronas arrancan en 0 (lo anterior no cuenta).
create table if not exists inventario_reinicio (cat text primary key, desde timestamptz not null default now(), hecho_por uuid references auth.users(id), nota text);
alter table inventario_reinicio enable row level security;
create policy "reinicio ver" on inventario_reinicio for select to authenticated using (es_personal());
create policy "reinicio director" on inventario_reinicio for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
-- 074 (2026-12-12) Apartados en el punto de venta: venta pagada con cliente identificado; sale del inventario y queda
--   "por recoger" hasta que se marca "Ya se lo llevó".
alter table ventas add column if not exists apartado boolean not null default false;
alter table ventas add column if not exists apartado_cliente bigint references clientes(id);
alter table ventas add column if not exists apartado_nombre text;
alter table ventas add column if not exists apartado_entregado_at timestamptz;
-- funciones venta_apartar(p_venta, p_cliente, p_nombre) y venta_apartado_entregar(p_venta): es_personal(), security definer
