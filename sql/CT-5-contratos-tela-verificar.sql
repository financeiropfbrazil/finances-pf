-- =====================================================================
-- Conferência do CT-5 (PLANO-CONTRATOS.md) — só leitura.
-- Valor encontrado × esperado logo depois de aplicar sql/CT-5-contratos-tela.sql.
-- =====================================================================
with c as (
  select 'permissão contratos.access' as item,
         (select count(*) from public.hub_permissions where codigo = 'contratos.access' and modulo = 'contratos')::text as valor,
         '1' as esperado
  union all
  select 'papel gestor_contratos (não sistema)',
         (select count(*) from public.hub_roles where codigo = 'gestor_contratos' and nome = 'Gestor de Contratos'
             and modulo = 'contratos' and not is_system)::text, '1'
  union all
  select 'papel ligado à permissão',
         (select count(*) from public.hub_role_permissions rp
            join public.hub_roles r on r.id = rp.role_id join public.hub_permissions p on p.id = rp.permission_id
           where r.codigo = 'gestor_contratos' and p.codigo = 'contratos.access')::text, '1'
  union all
  select 'usuários com o papel (atribuição é do Pedro)',
         (select count(*) from public.hub_user_roles ur join public.hub_roles r on r.id = ur.role_id
           where r.codigo = 'gestor_contratos' and ur.revogado_em is null)::text, '0'
  union all
  select 'funções criadas',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('_contratos_filtrados', 'contratos_listar', 'contrato_detalhe'))::text, '3'
  union all
  select 'RPCs SECURITY DEFINER',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('contratos_listar', 'contrato_detalhe') and prosecdef)::text, '2'
  union all
  select 'anon executa alguma',
         (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace
             and proname in ('_contratos_filtrados', 'contratos_listar', 'contrato_detalhe')
             and has_function_privilege('anon', p.oid, 'execute'))::text, '0'
  union all
  select 'authenticated executa listar e detalhe',
         (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace
             and proname in ('contratos_listar', 'contrato_detalhe')
             and has_function_privilege('authenticated', p.oid, 'execute'))::text, '2'
  union all
  select 'authenticated executa o filtro interno',
         (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace
             and proname = '_contratos_filtrados'
             and has_function_privilege('authenticated', p.oid, 'execute'))::text, '0'
  union all
  select 'RLS das tabelas contratos* intacta (leitura direta só admin)',
         (select count(*) from pg_policies where schemaname = 'public'
             and tablename in ('contratos', 'contratos_versao'))::text, '2'
)
select item, valor, esperado, (valor = esperado) as ok from c;
