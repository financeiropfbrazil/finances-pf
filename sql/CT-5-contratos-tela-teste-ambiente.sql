-- CT-5 — ambiente LOCAL (Postgres 16) para testar sql/CT-5-contratos-tela.sql. NUNCA rodar no Supabase.
-- Pré-requisito: CT-2-contratos-teste-ambiente.sql + CT-2-contratos.sql já aplicados e a cópia carregada
-- (lista completa + Load do 017 e do 060). auth.uid(), _is_admin() e user_has_permission() são as definições
-- REAIS de produção lidas em 04/12/2026; tabelas de nomes com dados de teste (o 060 sem nome de produto).
-- Ambiente local do CT-5: definições REAIS de produção (lidas em 04/12/2026) de auth.uid(),
-- _is_admin() e user_has_permission(); tabelas de papéis e de nomes mínimas.
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $f$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $f$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table public.profiles (user_id uuid primary key, is_admin boolean default false);
create or replace function public._is_admin() returns boolean language sql stable security definer
  set search_path to 'public', 'auth' as $f$
  SELECT COALESCE((SELECT is_admin FROM public.profiles WHERE user_id = auth.uid()), false); $f$;
create table public.hub_permissions (id uuid primary key default gen_random_uuid(), codigo text not null unique,
  nome text not null, descricao text, modulo text not null, created_at timestamptz not null default now());
create table public.hub_roles (id uuid primary key default gen_random_uuid(), codigo text not null unique, nome text not null,
  descricao text, modulo text not null, is_system boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.hub_role_permissions (id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.hub_roles(id) on delete cascade,
  permission_id uuid not null references public.hub_permissions(id) on delete cascade,
  created_at timestamptz not null default now(), unique (role_id, permission_id));
create table public.hub_user_roles (id uuid primary key default gen_random_uuid(), user_id uuid not null,
  role_id uuid not null references public.hub_roles(id) on delete restrict, atribuido_por uuid,
  atribuido_em timestamptz not null default now(), revogado_por uuid, revogado_em timestamptz, motivo text);
create or replace function public.user_has_permission(p_user_id uuid, p_permission_code text) returns boolean
  language plpgsql security definer set search_path to 'public' as $f$
DECLARE v_is_admin BOOLEAN; v_has_perm BOOLEAN;
BEGIN
  SELECT COALESCE(is_admin, FALSE) INTO v_is_admin FROM public.profiles WHERE user_id = p_user_id LIMIT 1;
  IF v_is_admin THEN RETURN TRUE; END IF;
  SELECT EXISTS( SELECT 1 FROM public.hub_user_roles ur JOIN public.hub_role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.hub_permissions p ON p.id = rp.permission_id
    WHERE ur.user_id = p_user_id AND ur.revogado_em IS NULL AND p.codigo = p_permission_code ) INTO v_has_perm;
  RETURN COALESCE(v_has_perm, FALSE);
END; $f$;
-- outra permissão/papel já existentes (o CT-5 não pode mexer neles)
insert into public.hub_permissions (codigo, nome, modulo) values ('vendas.notas.access', 'Ver notas de saída', 'vendas');
insert into public.hub_roles (codigo, nome, modulo) values ('visualizador_vendas', 'Visualizador de Vendas', 'vendas');
-- usuários: A comum (sem papel), B admin
insert into public.profiles values ('aaaaaaaa-0000-0000-0000-000000000001', false), ('bbbbbbbb-0000-0000-0000-000000000002', true);
-- nomes (o 060 fica sem nome de produto de propósito)
create table public.compras_entidades_cache (id uuid primary key default gen_random_uuid(), codigo_entidade text not null unique,
  cnpj text, nome text, nome_fantasia text);
insert into public.compras_entidades_cache (codigo_entidade, cnpj, nome) values
  ('0001861', '66901633000100', 'ENTIDADE TESTE 1861'), ('0000003', null, 'ENTIDADE TESTE 3');
create table public.stock_products (id uuid primary key default gen_random_uuid(), codigo_produto text unique, nome_produto text);
insert into public.stock_products (codigo_produto, nome_produto) values ('002.005', 'SERVIÇO TESTE');
create table public.classes_rec_desp (id uuid primary key default gen_random_uuid(), codigo text unique, nome text);
insert into public.classes_rec_desp (codigo, nome) values ('16.01', 'CLASSE TESTE 16.01'), ('20.04', 'CLASSE TESTE 20.04');
create table public.cost_centers (id uuid primary key default gen_random_uuid(), erp_code text unique, name text);
insert into public.cost_centers (erp_code, name) values ('00008.00002.00001', 'CC TESTE 1'), ('00008.00002.00002', 'CC TESTE 2'),
  ('00010.00002.00003', 'CC TESTE 3');
