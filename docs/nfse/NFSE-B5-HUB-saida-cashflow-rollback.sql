-- RODAR NO FINANCIAL HUB — desfaz a NFSE-B5. Antes, apagar o segredo CASHFLOW_BOLETOS_KEY (fecha a porta).
drop function if exists public.boleto_cashflow_lista();
drop table if exists public.boleto_cashflow_log;
delete from public.sync_settings where job_name = 'exportar-boletos-cashflow';
