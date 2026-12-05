-- 056: la página pública puede leer los precios de temporada (decoración navideña), para ofrecerla al agendar.
drop policy if exists "extras temporada publico" on extras_temporada;
create policy "extras temporada publico" on extras_temporada for select to anon using (true);
