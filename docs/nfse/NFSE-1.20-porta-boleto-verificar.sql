-- NFSE-1.20 — VERIFICAR (só leitura). Esperado: tabela com RLS ligado, sem política, sem acesso de anon/authenticated/
-- klaus_readonly; interruptor ligado; e, depois do teste do Pedro no servidor, uma linha 'entregue' por pedido.
select 'rls' item, (select relrowsecurity::text from pg_class where oid = 'public.nfse_boleto_entrega'::regclass) valor
union all
select 'politicas', (select count(*)::text from pg_policies where schemaname = 'public' and tablename = 'nfse_boleto_entrega')
union all
select 'acesso_publico', (select coalesce(string_agg(distinct grantee || ':' || privilege_type, ', '), 'nenhum')
                            from information_schema.role_table_grants
                           where table_schema = 'public' and table_name = 'nfse_boleto_entrega'
                             and grantee in ('anon', 'authenticated', 'klaus_readonly'))
union all
select 'interruptor', (select enabled::text || coalesce(' — ' || paused_reason, '') from public.sync_settings where job_name = 'entregar-boleto-nfse')
union all
select 'ultimas_entregas', (select coalesce(string_agg(to_char(criado_em at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' ' || resultado
                                                       || ' ' || coalesce(right(chave_acesso, 8), '-') || ' qtd=' || qtd_boletos, ' | ' order by criado_em desc), 'nenhuma')
                              from (select * from public.nfse_boleto_entrega order by criado_em desc limit 5) e);
