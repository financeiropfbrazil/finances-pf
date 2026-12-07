-- =====================================================================
-- NFSE-1.19-B1 — Releitura dos MovEstq suspeitos no espelho de lançamentos (rastreio_nf)
-- Projeto: hbtggrbauguukewiknew. OK do Pedro: "sim, pode seguir com a B1" (30/11/2026).
-- Prompt: docs/nfse/NFSE-1.19-PROMPT.md · diagnóstico: PLANO-NFSE.md, diário de 30/11 (NFSE-1.19-B1).
--
-- Problema: cada MovEstq é lido uma vez pela Edge sync-parcelas-pagar-cron (passo B2) e nunca mais; o
--   rastreio_nf não percebe exclusão no Alvo (NFS-e 40 da Alfacont, MovEstq 22637: excluído no Alvo,
--   'ok' no Hub).
-- Solução (parte SQL; a Edge v10 trata a resposta "200 + nulo" do Alvo como excluída):
--   função rastreio_nf_marcar_releitura() põe status 'recarregar' — a Edge relê e grava 'ok' de novo ou
--   'nao_encontrada' — só nas linhas 'ok' suspeitas:
--     (a) o título do contas a pagar saiu do espelho DEPOIS da última leitura do MovEstq e não sobrou
--         título vivo (o caso da Alfacont 40); relida uma vez: a nova leitura fica mais nova que a saída;
--     (b) NFS-e de entrada dos últimos 90 dias sem título vivo no contas a pagar, lida há mais de 1 dia
--         (as "lançadas sem título": Telefônica ×4, FIESP 504…) — no máximo 1 releitura por dia cada.
--   Job pg_cron novo 'rastreio-nf-releitura' (de hora em hora, :23). O portão do job 34
--   (call_sync_parcelas_pagar_nf_cron) já acorda a Edge quando há linha 'recarregar'.
-- Segurança: SECURITY DEFINER, sem uso por usuário — EXECUTE revogado de public, anon e authenticated.
-- Rollback: NFSE-1.19-B1-releitura-rollback.sql.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'rastreio_nf_marcar_releitura') then
    raise exception 'rastreio_nf_marcar_releitura já existe — conferir antes de aplicar';
  end if;
  if exists (select 1 from cron.job where jobname = 'rastreio-nf-releitura') then
    raise exception 'job rastreio-nf-releitura já existe — conferir antes de aplicar';
  end if;
end $$;

create function public.rastreio_nf_marcar_releitura()
returns integer
language plpgsql
security definer
set search_path = public
as $$
-- NFSE-1.19-B1 (PLANO-NFSE): marca para a Edge reler os MovEstq 'ok' que podem ter sido excluídos no Alvo.
declare
  v_n integer;
begin
  update public.rastreio_nf r
     set status = 'recarregar'
   where r.codigo_empresa_filial = '1.01'
     and r.status = 'ok'
     and not exists (select 1 from public.fin_parcelas_pagar f
                     where f.chave_movestq = r.chave_movestq and f.ausente_no_alvo_em is null)
     and (
           -- (a) título saiu do espelho do contas a pagar depois da última leitura do MovEstq
           exists (select 1 from public.fin_parcelas_pagar f
                   where f.chave_movestq = r.chave_movestq and f.ausente_no_alvo_em > r.carregado_em)
           -- (b) NFS-e de entrada dos últimos 90 dias sem título, lida há mais de 1 dia
        or (r.especie = 'NFS-e' and r.operacao is distinct from 'Saída'
            and r.data_entrada >= current_date - 90
            and r.carregado_em < now() - interval '1 day')
         );
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

comment on function public.rastreio_nf_marcar_releitura() is
  'NFSE-1.19-B1 (PLANO-NFSE.md): põe status ''recarregar'' nas linhas ok do rastreio_nf que podem ter sido excluídas no '
  'Alvo — título que saiu do contas a pagar depois da leitura, ou NFS-e de 90 dias sem título lida há mais de 1 dia. '
  'A Edge sync-parcelas-pagar-cron (v10) relê e grava ok ou nao_encontrada. Só para o pg_cron (job rastreio-nf-releitura).';

revoke execute on function public.rastreio_nf_marcar_releitura() from public;
revoke execute on function public.rastreio_nf_marcar_releitura() from anon;
revoke execute on function public.rastreio_nf_marcar_releitura() from authenticated;

select cron.schedule('rastreio-nf-releitura', '23 * * * *', $cmd$ select public.rastreio_nf_marcar_releitura(); $cmd$);
