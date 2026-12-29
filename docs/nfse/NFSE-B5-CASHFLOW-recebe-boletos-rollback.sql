-- RODAR NO CASHFLOW P&F BR — desfaz a recepção dos boletos do Hub. Não toca nas tabelas de CNAB nem nas do Alvo.
select cron.unschedule('hub-boletos') where exists (select 1 from cron.job where jobname = 'hub-boletos');
drop view if exists public.v_hub_boletos_validos;
drop function if exists public.hub_boletos_ciclo();
drop function if exists public.hub_boletos_aplicar(jsonb);
drop table if exists public.hub_boletos_execucoes, public.hub_boletos_config, public.hub_boletos;
delete from vault.secrets where name = 'hub_boletos_key';
