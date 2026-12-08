-- 067 (2026-12-08) Colaborador puede VER pedidos (solo lectura) y tabla pronostico_registro
-- (lo que de verdad se llevó al local contra lo que sugirió el pronóstico, para que aprenda).
drop policy if exists "pedidos ver colaborador" on pedidos;
create policy "pedidos ver colaborador" on pedidos for select to authenticated using (
  exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol = 'colaborador'));

create table if not exists pronostico_registro (
  fecha date primary key,
  sugerido jsonb not null default '{}'::jsonb,
  llevado jsonb not null default '{}'::jsonb,
  detalle jsonb not null default '{}'::jsonb,
  registrado_por uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table pronostico_registro enable row level security;
drop policy if exists "pronostico registro personal" on pronostico_registro;
create policy "pronostico registro personal" on pronostico_registro for all to authenticated
  using (exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol in ('director','produccion','colaborador')))
  with check (exists (select 1 from perfiles where perfiles.user_id = auth.uid() and perfiles.rol in ('director','produccion','colaborador')));
