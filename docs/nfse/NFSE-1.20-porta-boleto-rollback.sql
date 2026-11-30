-- =====================================================================
-- NFSE-1.20 — ROLLBACK da porta do boleto. Projeto: hbtggrbauguukewiknew.
-- Para FECHAR a porta sem apagar nada (o normal): apagar o segredo KLAUS_BOLETO_KEY no painel do Supabase
-- (Edge Functions → Secrets) ou desligar o interruptor:
--   update public.sync_settings set enabled = false, paused_reason = '<motivo>' where job_name = 'entregar-boleto-nfse';
-- Para DESFAZER de vez (com OK do Pedro — apaga o registro das entregas): este arquivo, e depois apagar a Edge
-- entregar-boleto-nfse no painel.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
end $$;

delete from public.sync_settings where job_name = 'entregar-boleto-nfse';
drop table if exists public.nfse_boleto_entrega;
