-- =====================================================================
-- NFSE-1.19-B1 — ROLLBACK da releitura (NFSE-1.19-B1-releitura-aplicar.sql). Projeto: hbtggrbauguukewiknew.
-- 1) tira o job do pg_cron; 2) devolve a 'ok' as linhas ainda em 'recarregar' que a Edge não releu (as já
--    relidas ficam como a Edge gravou: 'ok' ou 'nao_encontrada', que é o fato do Alvo); 3) remove a função.
-- A Edge volta à v9 por redeploy do commit 96e0db0 (supabase/functions/sync-parcelas-pagar-cron), com o
-- kill-switch do sync_settings('sync-parcelas-pagar') desligado durante o deploy.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
end $$;

select cron.unschedule('rastreio-nf-releitura')
 where exists (select 1 from cron.job where jobname = 'rastreio-nf-releitura');

update public.rastreio_nf set status = 'ok'
 where codigo_empresa_filial = '1.01' and status = 'recarregar' and numero is not null;

drop function if exists public.rastreio_nf_marcar_releitura();
