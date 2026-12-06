
-- ===== 064 =====
alter table transferencias add column if not exists releida_ia boolean not null default false;   -- la revisión automática relee con IA una sola vez las que no tienen monto
