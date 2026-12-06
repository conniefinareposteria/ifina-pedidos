-- 063: las transferencias "Banxico no la encuentra" se revisan solas cada 10 minutos (3 a la vez, para que Banxico no bloquee).
-- Acción "cron_revisar" en la función bright-task. El secreto vive en config_privada (sin políticas: solo lo leen el
-- servidor y la función); aquí NO se guarda el valor.
create extension if not exists pg_net;
create extension if not exists pg_cron;
create table if not exists config_privada (clave text primary key, valor text not null);
alter table config_privada enable row level security;
-- insert into config_privada (clave, valor) values ('cron_secreto', '<secreto>');   -- se hizo aparte
select cron.schedule('revisar-transferencias', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://cmdiowwxpectngfidpuc.supabase.co/functions/v1/bright-task',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('accion', 'cron_revisar', 'secreto', (select valor from config_privada where clave = 'cron_secreto')),
    timeout_milliseconds := 120000);
$$);
