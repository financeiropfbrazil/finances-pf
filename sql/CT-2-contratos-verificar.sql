-- =====================================================================
-- Conferência do CT-2 (PLANO-CONTRATOS.md) — só leitura.
-- Cada linha traz o valor encontrado e o esperado logo depois de aplicar
-- sql/CT-2-contratos.sql (antes da carga do CT-4). ok = false → investigar.
-- =====================================================================
with c as (
  select 'tabelas criadas' as item,
         (select count(*) from pg_class where relnamespace = 'public'::regnamespace
             and relkind = 'r' and relname in ('contratos', 'contratos_versao'))::text as valor,
         '2' as esperado
  union all
  select 'RLS ligado nas duas',
         (select count(*) from pg_class where relnamespace = 'public'::regnamespace
             and relname in ('contratos', 'contratos_versao') and relrowsecurity)::text, '2'
  union all
  select 'policies (só select de admin)',
         (select count(*) from pg_policies where schemaname = 'public'
             and tablename in ('contratos', 'contratos_versao') and cmd = 'SELECT')::text
         || '/' ||
         (select count(*) from pg_policies where schemaname = 'public'
             and tablename in ('contratos', 'contratos_versao'))::text, '2/2'
  union all
  select 'anon lê alguma tabela',
         (has_table_privilege('anon', 'public.contratos', 'select')
          or has_table_privilege('anon', 'public.contratos_versao', 'select'))::text, 'false'
  union all
  select 'authenticated escreve alguma tabela',
         (has_table_privilege('authenticated', 'public.contratos', 'insert,update,delete')
          or has_table_privilege('authenticated', 'public.contratos_versao', 'insert,update,delete'))::text, 'false'
  union all
  select 'funções contratos* criadas',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
             and proname like 'contratos%')::text, '6'
  union all
  select 'funções que anon executa',
         (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace
             and proname like 'contratos%' and has_function_privilege('anon', p.oid, 'execute'))::text, '0'
  union all
  select 'funções que authenticated executa',
         (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace
             and proname like 'contratos%' and has_function_privilege('authenticated', p.oid, 'execute'))::text, '0'
  union all
  select 'RPCs que service_role executa',
         (select count(*) from pg_proc p where pronamespace = 'public'::regnamespace
             and proname in ('contratos_registrar_lista', 'contratos_gravar_detalhe', 'contratos_registrar_falha')
             and has_function_privilege('service_role', p.oid, 'execute'))::text, '3'
  union all
  select 'RPCs SECURITY DEFINER',
         (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
             and proname in ('contratos_registrar_lista', 'contratos_gravar_detalhe', 'contratos_registrar_falha')
             and prosecdef)::text, '3'
  union all
  select 'sync_runs aceita contratos',
         (select (pg_get_constraintdef(oid) like '%''contratos''::text%')::text
            from pg_constraint where conname = 'sync_runs_job_type_check'), 'true'
  union all
  select 'sync_runs mantém nf_saida e envio_aprovacao',
         (select (pg_get_constraintdef(oid) like '%''nf_saida''::text, ''envio_aprovacao''::text, ''contratos''::text%')::text
            from pg_constraint where conname = 'sync_runs_job_type_check'), 'true'
  union all
  select 'sync_settings sync-contratos',
         (select count(*) from public.sync_settings where job_name = 'sync-contratos')::text, '1'
  union all
  select 'contratos no espelho (antes do CT-4)',
         (select count(*) from public.contratos)::text, '0'
)
select item, valor, esperado, (valor = esperado) as ok from c;
