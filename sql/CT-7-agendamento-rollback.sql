-- Rollback do CT-7 (PLANO-CONTRATOS.md): tira a rotina de Contratos do agendamento.
-- Para só pausar (sem apagar o job): select cron.alter_job(<jobid>, active := false);
select cron.unschedule('sync-contratos-horario');
update public.sync_settings
   set schedule_cron = 'sem agendamento — CT-7 desfeito; evitar o minuto :20 (rotina de Vendas)', updated_at = now()
 where job_name = 'sync-contratos';
