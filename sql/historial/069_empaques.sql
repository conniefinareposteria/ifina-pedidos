-- 069 (2026-12-08) Conteo de cajas y bases (10, 12, 14 y 16 pulgadas) desde Producción.
-- Aviso a la directora cuando quedan pocas: 10 y 12 pulgadas al llegar a 50; 14 y 16 al llegar a 30.
create table if not exists empaques (
  tipo text not null check (tipo in ('caja','base')),
  medida int not null,
  cantidad int not null default 0,
  minimo int not null,
  avisado boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_por uuid references auth.users(id),
  primary key (tipo, medida)
);
insert into empaques (tipo, medida, minimo) values
  ('caja',10,50),('caja',12,50),('caja',14,30),('caja',16,30),
  ('base',10,50),('base',12,50),('base',14,30),('base',16,30)
on conflict (tipo, medida) do nothing;
alter table empaques enable row level security;
drop policy if exists "empaques ver" on empaques;
create policy "empaques ver" on empaques for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')));

-- Guardar el conteo; si alguna queda en el mínimo o menos, aviso a la directora (una vez, hasta que vuelva a subir)
create or replace function empaques_guardar(p_conteo jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_cant int; v_bajos text := '';
begin
  if not exists (select 1 from perfiles where user_id = auth.uid() and rol in ('director','produccion')) then raise exception 'Sin permiso'; end if;
  for r in select * from empaques loop
    if p_conteo ? (r.tipo || '_' || r.medida) then
      v_cant := greatest(0, (p_conteo ->> (r.tipo || '_' || r.medida))::int);
      update empaques set cantidad = v_cant, updated_at = now(), updated_por = auth.uid(),
        avisado = case when v_cant > r.minimo then false else avisado end
        where tipo = r.tipo and medida = r.medida;
      if v_cant <= r.minimo and not r.avisado then
        v_bajos := v_bajos || case when v_bajos = '' then '' else ', ' end || initcap(r.tipo) || 's de ' || r.medida || '" (quedan ' || v_cant || ')';
        update empaques set avisado = true where tipo = r.tipo and medida = r.medida;
      end if;
    end if;
  end loop;
  if v_bajos <> '' then
    insert into avisos (para, tipo, texto)
      select user_id, 'revisar', 'Comprar empaques: ' || v_bajos || '.' from perfiles where rol = 'director';
  end if;
end $$;
grant execute on function empaques_guardar(jsonb) to authenticated;
