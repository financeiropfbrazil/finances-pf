-- =====================================================================
-- NFSE-1.23 — parte C (porta do job 34): janela da releitura igual à da Edge v11.1
-- A parte B (aplicada em 17/12/2026 ~10h BRT) só evitava :18–:23 e :33–:44. Medido em sync_runs no mesmo dia:
-- :00 compras-status (job 1, até 136 s), 05:00–05:17 UTC varreduras de Vendas (jobs 38–41) e 23:00–23:07 UTC
-- produtos (job 20) também batem no Alvo. Regra nova = janelaOcupada() em
-- supabase/functions/sync-parcelas-pagar-cron/detalhe.ts (horas em UTC).
-- Aplicar DEPOIS da Edge v11.1 no ar. Só muda o cálculo da janela; o resto do corpo é o da parte B.
-- Rollback: reaplicar a parte B (NFSE-1.23-B-porta-aplicar.sql, sem o pré-voo de md5) ou, para voltar ao
-- corpo de antes da NFSE-1.23, o bloco da função em docs/nfse/NFSE-1.23-rollback.sql.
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
     <> 'ed6ef473e703b761ad57a725e17e48be' then
    raise exception 'pré-voo: porta não está no corpo da parte B (md5 ed6ef473…) — reler antes';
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
  v_hora       int  := extract(hour from (now() at time zone 'UTC'))::int;
  v_ocupada    boolean;
begin
  v_safe := case when p_triggered_by in ('pg_cron', 'manual_admin', 'test') then p_triggered_by else 'pg_cron' end;
  -- Mesma regra de janelaOcupada() na Edge (UTC): :00 compras-status, :20 Vendas, :35 contas a pagar,
  -- :40 Contratos, 05:00–05:20 varreduras de Vendas, 23:00–23:10 produtos.
  v_ocupada := v_minuto <= 2 or v_minuto between 18 and 23 or v_minuto between 33 and 44
               or (v_hora = 5 and v_minuto <= 20) or (v_hora = 23 and v_minuto <= 10);

  -- Filas vazias (pedidos sem NF, títulos e NFs): não chama a função.
  -- Itens em espera ou estacionados (rastreio_tentativa, LR-PAG F2) não contam:
  -- sem isso, um item que o Alvo recusa dispararia a função a cada 3 min.
  -- NFSE-1.23: conta também a releitura do detalhe (NF ok sem detalhe_em), fora da janela
  -- de outras rotinas no Alvo (v_ocupada, acima).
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
     and not (not v_ocupada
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
