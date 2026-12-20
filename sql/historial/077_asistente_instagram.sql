-- 077 · Asistente de Instagram (19-dic-2026)
-- Configuración (una sola fila): prender/apagar, pedidos cerrados, instrucciones del dueño para el bot.
create table if not exists asistente_config (
  id int primary key default 1 check (id = 1),
  activo boolean not null default false,
  pedidos_cerrados boolean not null default false,
  instrucciones text not null default '',
  updated_at timestamptz default now()
);
insert into asistente_config (id) values (1) on conflict (id) do nothing;

-- Un renglón por persona que escribe por Instagram
create table if not exists asistente_chats (
  ig_id text primary key,                    -- ID de Instagram de la persona (IGSID)
  usuario text, nombre text,
  estado text not null default 'bot' check (estado in ('bot','escalado','humano')),
  motivo text,                               -- por qué se pasó a una persona
  humano_hasta timestamptz,                  -- si el dueño contestó desde Instagram, el bot no habla hasta esta hora
  ultimo_at timestamptz default now(),
  created_at timestamptz default now()
);
-- Mensajes (cliente, bot o dueño)
create table if not exists asistente_mensajes (
  id bigint generated always as identity primary key,
  ig_id text not null references asistente_chats(ig_id) on delete cascade,
  de text not null check (de in ('cliente','bot','dueno')),
  texto text, adjuntos jsonb, mid text unique,
  created_at timestamptz default now()
);
create index if not exists asistente_mensajes_chat on asistente_mensajes (ig_id, created_at desc);

alter table asistente_config enable row level security;
alter table asistente_chats enable row level security;
alter table asistente_mensajes enable row level security;
drop policy if exists "asistente config directora" on asistente_config;
create policy "asistente config directora" on asistente_config for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
drop policy if exists "asistente chats directora" on asistente_chats;
create policy "asistente chats directora" on asistente_chats for all to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'))
  with check (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
drop policy if exists "asistente mensajes directora" on asistente_mensajes;
create policy "asistente mensajes directora" on asistente_mensajes for select to authenticated
  using (exists (select 1 from perfiles where user_id = auth.uid() and rol = 'director'));
