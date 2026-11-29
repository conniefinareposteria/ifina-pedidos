-- 046: asegura las columnas de transferencias que usa la validación y recarga el caché de Supabase.
-- Se puede correr más de una vez sin riesgo.
alter table transferencias add column if not exists cuenta_destino text;
alter table transferencias add column if not exists liga_id bigint references pago_ligas(id) on delete set null;
notify pgrst, 'reload schema';
