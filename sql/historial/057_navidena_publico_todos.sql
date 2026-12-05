-- 057: los clientes con cuenta (sesión iniciada) también leen los precios de temporada; antes solo anon y el personal.
drop policy if exists "extras temporada publico" on extras_temporada;
create policy "extras temporada publico" on extras_temporada for select to anon, authenticated using (true);
