-- NFSE-B1 — VERIFICAR (só leitura). Esperado ao lado de cada consulta.
-- 1) Situação das leituras: fila 0; nada parado em 'lendo'; 'falha' só com ultimo_erro para olhar.
select origem, status, count(*) pdfs, sum(qtd_boletos) boletos, max(ultimo_erro) erro from public.boleto_leitura_controle group by 1, 2 order by 1, 2;
select count(*) as fila from public.boleto_leitura_fila(30);
-- 2) Boletos lidos: digitos_ok = boletos. O que não está liberado é para uma pessoa conferir.
select count(*) boletos, count(*) filter (where confere_digitos) digitos_ok, count(*) filter (where linha_perfeita) perfeitas,
       count(*) filter (where liberada) liberadas from public.boleto_leitura;
-- 3) A mesma linha em mais de uma nota = boleto anexado na nota errada.
select linha_digitavel, count(distinct chave_acesso) notas from public.boleto_leitura group by 1 having count(distinct chave_acesso) > 1;
-- 4) Permissões: tabelas só postgres/service_role; só boleto_leitura_da_nota para authenticated; nada para anon.
select relname, relrowsecurity, relacl::text from pg_class where relname in ('boleto_leitura', 'boleto_leitura_controle') and relkind = 'r';
select proname, proacl::text from pg_proc where proname like '%boleto_leitura%' order by 1;
-- 5) Automático ligado: interruptor true, 2 gatilhos, 1 agendamento ativo.
select enabled, paused_reason from public.sync_settings where job_name = 'boleto-leitura';
select tgrelid::regclass, tgname, tgenabled from pg_trigger where tgname like 'trg_boleto_leitura%';
select jobid, schedule, active from cron.job where jobname = 'boleto-leitura-repescagem';
-- 6) NFSE-B3: boleto × parcela. Um boleto por parcela (o índice garante); 'conferir' traz o motivo.
select situacao, regra, motivo, count(*), count(*) filter (where pronta) prontas from public.v_boleto_parcela group by 1, 2, 3 order by 1, 2, 3;
