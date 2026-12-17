-- =====================================================================
-- NFSE-1.23 — parte B (porta do job 34): chamar a Edge também para a releitura do detalhe
-- A função call_sync_parcelas_pagar_nf_cron (job 34, */3) só chama a Edge quando há fila (B1, B2, P).
-- Sem isto, a releitura dos lançamentos antigos (status ok, detalhe_em nulo) nunca rodaria.
-- Aplicar DEPOIS da Edge v11 no ar (com a v10, a chamada seria inútil).
-- Releitura só fora dos minutos :18–:23 e :33–:44 (Vendas :20, contas a pagar :35, Contratos :40),
-- a mesma regra de janelaOcupada() em supabase/functions/sync-parcelas-pagar-cron/detalhe.ts.
-- Rollback: o bloco da função em docs/nfse/NFSE-1.23-rollback.sql (corpo anterior, md5 cf4007e2…).
-- =====================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2500 then
    raise exception 'pré-voo: banco errado?';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'rastreio_nf' and column_name = 'detalhe_em') then
    raise exception 'pré-voo: parte A (detalhe_em) não aplicada';
  end if;
  if (select md5(pg_get_functiondef('public.call_sync_parcelas_pagar_nf_cron(text)'::regprocedure)))
     <> 'cf4007e2efe9395469aa59116a635ddc' then
    raise exception 'pré-voo: corpo de call_sync_parcelas_pagar_nf_cron mudou desde 17/12/2026 — reler antes';
  end if;
end $$;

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
  v_minuto     int  := extract(minute from now())::int;
begin
  v_safe := case when p_triggered_by in ('pg_cron', 'manual_admin', 'test') then p_triggered_by else 'pg_cron' end;

  -- Filas vazias (pedidos sem NF, títulos e NFs): não chama a função.
  -- Itens em espera ou estacionados (rastreio_tentativa, LR-PAG F2) não contam:
  -- sem isso, um item que o Alvo recusa dispararia a função a cada 3 min.
  -- NFSE-1.23: conta também a releitura do detalhe (NF ok sem detalhe_em), fora dos minutos
  -- de outras rotinas no Alvo (:18–:23 e :33–:44) — mesma regra de janelaOcupada() na Edge.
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
                                         and (t.tentativas >= 5 or t.proxima_em > now())))
     and not (v_minuto not between 18 and 23
              and v_minuto not between 33 and 44
              and exists (select 1 from public.rastreio_nf r
                          where r.codigo_empresa_filial = '1.01' and r.status = 'ok' and r.detalhe_em is null
                            and not exists (select 1 from public.rastreio_tentativa t
                                            where t.etapa = 'B2' and t.chave = r.chave_movestq::text
                                              and (t.tentativas >= 5 or t.proxima_em > now())))) then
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

-- create or replace sobre função existente preserva dono, SECURITY DEFINER e ACL; conferir mesmo assim.
do $$ begin
  if has_function_privilege('anon', 'public.call_sync_parcelas_pagar_nf_cron(text)', 'execute')
     or has_function_privilege('authenticated', 'public.call_sync_parcelas_pagar_nf_cron(text)', 'execute') then
    raise exception 'conferência: anon/authenticated com EXECUTE na porta';
  end if;
end $$;

commit;
