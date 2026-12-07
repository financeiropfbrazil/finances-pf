-- CT-2 — ambiente LOCAL que imita o Supabase (papéis anon/authenticated/service_role, default privileges
-- que concedem EXECUTE nominalmente, _is_admin() controlável, sync_runs com a regra de 16 tipos de 04/12/2026
-- e sync_settings). Só para teste em Postgres 16 local — NUNCA rodar no Supabase.
-- Ambiente que imita o Supabase o suficiente para o CT-2
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
-- default privileges do Supabase: EXECUTE e tabelas concedidos NOMINALMENTE
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- _is_admin(): no teste, controlado por set_config('teste.is_admin', 'true'|'false', ...)
create function public._is_admin() returns boolean language sql stable as $$
  select coalesce(current_setting('teste.is_admin', true), 'false') = 'true' $$;

create table public.compras_pedidos (id int);
create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz default now(), finished_at timestamptz, triggered_by text,
  job_type text, total_candidatos int default 0, total_consultados int default 0,
  total_mudaram int default 0, total_erros int default 0, duracao_ms int, detalhes jsonb, observacao text,
  constraint sync_runs_job_type_check check (job_type = any (array[
    'requisicoes'::text, 'pedidos'::text, 'bicephalous'::text, 'despesas'::text,
    'docfin_despesas'::text, 'nfe'::text, 'intercompany'::text, 'lote'::text,
    'produtos'::text, 'laudos'::text, 'reqmat'::text, 'estoque'::text,
    'parcelas_pagar'::text, 'nfse_adn'::text, 'nf_saida'::text, 'envio_aprovacao'::text])));
create table public.sync_settings (
  id uuid primary key default gen_random_uuid(), job_name text not null unique,
  enabled boolean not null default true, schedule_cron text not null,
  paused_at timestamptz, paused_by uuid, paused_reason text, updated_at timestamptz not null default now());
alter table public.sync_settings enable row level security;
insert into public.sync_settings (job_name, schedule_cron) values ('sync-nf-saida', '20 10-23 * * 1-5');
