-- NFSE-1.19-B1 — VERIFICAR (só leitura). Esperado depois da aplicação (30/11/2026):
--   função rastreio_nf_marcar_releitura com EXECUTE só para postgres/service_role; job 'rastreio-nf-releitura' (46) ativo;
--   na rodada seguinte da Edge (v10), as linhas 'recarregar' voltam a 'ok' ou viram 'nao_encontrada';
--   22637 (Alfacont 40) = nao_encontrada; Telefônica 20773/21252/22199 e FIESP 21601 = ok;
--   sync_runs com carimbo 'edge v10-2026-11-30' e sem falha.
select 'funcao_acl' item, (select array_to_string(p.proacl, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                           where n.nspname = 'public' and p.proname = 'rastreio_nf_marcar_releitura') valor
union all
select 'anon_ou_authenticated_executam',
       (has_function_privilege('anon', 'public.rastreio_nf_marcar_releitura()', 'execute')
        or has_function_privilege('authenticated', 'public.rastreio_nf_marcar_releitura()', 'execute'))::text
union all
select 'job', (select jobid || ' ' || schedule || ' ativo=' || active from cron.job where jobname = 'rastreio-nf-releitura')
union all
select 'status_rastreio', (select string_agg(status || '=' || n, ', ' order by status)
                           from (select status, count(*) n from public.rastreio_nf group by 1) s)
union all
select 'casos', (select string_agg(chave_movestq || ' ' || coalesce(numero, '') || '=' || status, ', ' order by chave_movestq)
                 from public.rastreio_nf where codigo_empresa_filial = '1.01'
                   and chave_movestq in (22637, 20773, 21252, 22199, 21601, 20925))
union all
select 'ultimas_execucoes', (select string_agg(to_char(started_at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ' '
                                               || coalesce(left(observacao, 150), '(rodando)'), ' || ' order by started_at desc)
                             from (select * from public.sync_runs where job_type = 'parcelas_pagar'
                                   order by started_at desc limit 3) r);
