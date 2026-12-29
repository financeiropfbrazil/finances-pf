-- =====================================================================
-- NFSE-B1 — ROLLBACK da leitura automática do boleto. Os anexos (nfe_anexo, nfse_anexo e as pastas) não são tocados.
-- ⚠ Apaga as leituras guardadas (dá para reler, com novo custo de IA). Para só PARAR, use o interruptor:
--   update public.sync_settings set enabled = false, paused_reason = '...' where job_name = 'boleto-leitura';
-- Antes de rodar: republicar a Edge nfse-ler-boleto na versão v2-2026-10-30 (a v3 grava nestas tabelas).
-- =====================================================================
select cron.unschedule('boleto-leitura-repescagem') where exists (select 1 from cron.job where jobname = 'boleto-leitura-repescagem');
drop trigger if exists trg_boleto_leitura_nfe  on public.nfe_anexo;
drop trigger if exists trg_boleto_leitura_nfse on public.nfse_anexo;
drop function if exists public.boleto_leitura_ao_anexar();
drop function if exists public.call_boleto_leitura_cron(integer);
drop function if exists public.boleto_leitura_da_nota(text, text);
drop function if exists public.boleto_leitura_falhou(uuid, text);
drop function if exists public.boleto_leitura_gravar(uuid, jsonb);
drop function if exists public.boleto_leitura_reservar(text, uuid, text);
drop function if exists public.boleto_leitura_fila(integer);
drop table if exists public.boleto_leitura;
drop table if exists public.boleto_leitura_controle;
delete from public.sync_settings where job_name = 'boleto-leitura';
