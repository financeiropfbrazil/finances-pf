-- =====================================================================
-- NFSE-1.23 — rollback (só com OK explícito do Pedro: tem DROP)
-- Ordem: 1) republicar a Edge v10 (git: supabase/functions/sync-parcelas-pagar-cron/index.ts no commit c3afa6e,
--           sem detalhe.ts) — senão a v11 tenta gravar em coluna/tabela que some;
--        2) bloco A (porta do job 34) — volta ao corpo de antes da NFSE-1.23 (md5 cf4007e2efe9395469aa59116a635ddc),
--           desfazendo também as partes B e C (17/12/2026: B = md5 ed6ef473…, C = md5 31803334…);
--        3) bloco B (estrutura) — remove tabelas, índice e colunas novas.
-- Para só parar a releitura: B2_RELEITURA = 0 na Edge (redeploy). O bloco A sozinho só a reduz — a porta antiga
-- deixa de chamar a Edge por causa da releitura, mas cada chamada por outra fila ainda relê até 20.
-- =====================================================================

-- ── Bloco A: porta do job 34 (corpo anterior, idêntico ao medido em 17/12/2026) ──
begin;
CREATE OR REPLACE FUNCTION public.call_sync_parcelas_pagar_nf_cron(p_triggered_by text DEFAULT 'pg_cron'::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'vault'
AS $function$
declare
  v_secret     text;
  v_request_id bigint;
  v_url        text := 'https://hbtggrbauguukewiknew.supabase.co/functions/v1/sync-parcelas-pagar-cron';
  v_safe       text;
begin
  v_safe := case when p_triggered_by in ('pg_cron', 'manual_admin', 'test') then p_triggered_by else 'pg_cron' end;

  -- Filas vazias (pedidos sem NF, títulos e NFs): não chama a função.
  -- Itens em espera ou estacionados (rastreio_tentativa, LR-PAG F2) não contam:
  -- sem isso, um item que o Alvo recusa dispararia a função a cada 3 min.
  if not exists (select 1 from public.fin_parcelas_pagar f
                 where f.origem = 'Estoque' and f.load_em is null
                   and not exists (select 1 from public.rastreio_tentativa t
                                   where t.etapa = 'B1' and t.chave = f.chave_docfin::text
                                     and (t.tentativas >= 5 or t.proxima_em > now())))
     and not exists (select 1 from public.v_rastreio_nf_pendentes p
                     where not exists (select 1 from public.rastreio_tentativa t
                                       where t.etapa = 'B2' and t.chave = p.chave_movestq::text
                                         and (t.tentativas >= 5 or t.proxima_em > now())))
     and not exists (select 1 from public.v_rastreio_pedido_fila p
                     where not exists (select 1 from public.rastreio_tentativa t
                                       where t.etapa = 'P' and t.chave = p.pedido_numero
                                         and (t.tentativas >= 5 or t.proxima_em > now()))) then
    return null;
  end if;

  -- Outra execução ainda aberta (ex.: a diária das 06h40): não sobrepõe.
  if exists (select 1 from public.sync_runs
             where job_type = 'parcelas_pagar' and finished_at is null
               and started_at > now() - interval '4 minutes') then
    return null;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'sync_compras_cron_secret'
  limit 1;

  if v_secret is null then
    raise exception 'Secret sync_compras_cron_secret não encontrado no Vault';
  end if;

  select net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('triggered_by', v_safe, 'modo', 'nf'),
    timeout_milliseconds := 300000
  ) into v_request_id;

  return v_request_id;
end;
$function$;
do $$ begin
  if md5(pg_get_functiondef('public.call_sync_parcelas_pagar_nf_cron(text)'::regprocedure)) <> 'cf4007e2efe9395469aa59116a635ddc' then
    raise exception 'rollback A: corpo não voltou ao md5 anterior';
  end if;
end $$;
commit;

-- ── Bloco B: estrutura (DROP — só depois da v10 no ar e do bloco A) ──
begin;
set local lock_timeout = '5s';
drop table if exists public.rastreio_nf_rateio;
drop table if exists public.rastreio_nf_item;
drop index if exists public.rastreio_nf_sem_detalhe_idx;
alter table public.rastreio_nf
  drop column if exists codigo_cond_pag,
  drop column if exists codigo_tipo_pag_rec,
  drop column if exists codigo_usuario,
  drop column if exists integrado_financeiro,
  drop column if exists observacao,
  drop column if exists qtd_anexos,
  drop column if exists detalhe_em;
commit;
