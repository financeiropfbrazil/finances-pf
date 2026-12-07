-- Rollback do CT-4 (PLANO-CONTRATOS.md): remove a função de disparo.
-- Se já houver agendamento (CT-7) chamando-a, desligar o job ANTES (cron.alter_job(<jobid>, active := false)).
drop function if exists public.call_sync_contratos_cron(text, jsonb);
