-- NFSE-B3 — ROLLBACK. Não toca em boleto_leitura nem em fin_parcelas_pagar. A ligação é refeita do zero se reaplicar.
select cron.unschedule('boleto-parcela-atualizar') where exists (select 1 from cron.job where jobname = 'boleto-parcela-atualizar');
drop view if exists public.v_boleto_parcela;
drop function if exists public.boleto_parcela_atualizar();
drop table if exists public.boleto_parcela;
delete from public.sync_settings where job_name = 'boleto-parcela';
