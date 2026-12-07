-- =====================================================================
-- CT-7 — Agendamento da rotina de Contratos (PLANO-CONTRATOS.md §4.1.2)
-- Ordem do Pedro (04/12/2026): "pode ligar o CT-7 de hora em hora aos :40".
-- Janela: 07h40–19h40 BRT, dias úteis = '40 10-22 * * 1-5' em UTC (Brasília = UTC−3 fixo).
-- Fora do minuto :20 (rotina de Vendas, job 37 — §3.8). Sobrepõe 1×/dia com o job 30
-- (sync-parcelas-pagar-diario, '40 9,15' UTC) às 12h40 BRT: rotina leve, falha vira nova tentativa.
-- Molde: VND-6 — cron.schedule (o papel do MCP não faz "update cron.job"; ligar/desligar = cron.alter_job).
-- Rollback: sql/CT-7-agendamento-rollback.sql. Kill-switch sem mexer no cron:
--   update public.sync_settings set enabled = false, paused_reason = '…' where job_name = 'sync-contratos';
-- =====================================================================
do $$
begin
  if exists (select 1 from cron.job where jobname = 'sync-contratos-horario') then
    raise exception 'CT-7: job sync-contratos-horario já existe';
  end if;
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'call_sync_contratos_cron') then
    raise exception 'CT-7: call_sync_contratos_cron não existe (CT-4)';
  end if;
end
$$;

select cron.schedule('sync-contratos-horario', '40 10-22 * * 1-5', $cron$ select public.call_sync_contratos_cron('pg_cron'); $cron$) as jobid;

update public.sync_settings
   set schedule_cron = '40 10-22 * * 1-5 (UTC) = de hora em hora aos :40, 07h40–19h40 BRT, dias úteis (CT-7, 04/12/2026); evitar o :20 (Vendas)',
       updated_at = now()
 where job_name = 'sync-contratos';
