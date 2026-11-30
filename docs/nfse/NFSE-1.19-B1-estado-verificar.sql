-- NFSE-1.19-B1 — VERIFICAR o estado lancada_sem_titulo (só leitura). Esperado depois de aplicar (30/11/2026):
--   lancada_sem_titulo = 5 (FIESP 504; Telefônica 2316568, 2366855, 2418055, 2476827), nenhuma cancelada no fisco;
--   1 linha por nota; security_invoker e ACL iguais; as 3 funções com o trecho novo (2, 1 e 1 ocorrências).
-- Aplicado em 30/11/2026: md5 da view fbfd878abfba3b515ef2b4be319c7d84; nao_lancada 168 → 163.
select 'por_situacao' item, string_agg(situacao_alvo || '=' || n, ', ' order by situacao_alvo) valor
  from (select situacao_alvo, count(*) n from public.v_nfse_recebida group by 1) s
union all
select 'linhas_e_unicas', count(*) || ' / ' || count(distinct chave_acesso) from public.v_nfse_recebida
union all
select 'sem_titulo', count(*) || ' — ' || string_agg(left(prestador_nome, 22) || ' ' || numero || ' [' || situacao_fisco || '] MovEstq '
                                                   || alvo_chave_movestq, ' | ' order by prestador_nome, numero)
  from public.v_nfse_recebida where situacao_alvo = 'lancada_sem_titulo'
union all
select 'opcoes', (select reloptions::text from pg_class where oid = 'public.v_nfse_recebida'::regclass)
union all
select 'acl', (select string_agg(distinct grantee, ',') from information_schema.role_table_grants
                where table_schema = 'public' and table_name = 'v_nfse_recebida')
union all
select 'md5_view', md5(pg_get_viewdef('public.v_nfse_recebida'::regclass, true))
union all
select 'funcoes', (select string_agg(p.proname || '=' || ((length(pg_get_functiondef(p.oid))
                     - length(replace(pg_get_functiondef(p.oid), 'lancada_sem_titulo', ''))) / length('lancada_sem_titulo'))
                     || ' secdef=' || p.prosecdef || ' md5=' || md5(pg_get_functiondef(p.oid)), ', ' order by p.proname)
                   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname in ('nfse_recebidas_listar', 'nfse_relatorio_etapas', 'nfse_relatorio_questor'));
