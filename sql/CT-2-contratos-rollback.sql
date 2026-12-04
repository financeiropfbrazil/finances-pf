-- =====================================================================
-- Rollback do CT-2 (PLANO-CONTRATOS.md). Desfaz sql/CT-2-contratos.sql:
-- remove as funções e tabelas contratos*, a linha 'sync-contratos' de
-- sync_settings e volta o CHECK de sync_runs às 16 entradas de 04/12/2026.
--
-- ⚠ Apaga o espelho (contratos e contratos_versao). Os dados vêm do Alvo e
--   podem ser recarregados — o Alvo continua sendo o livro.
-- Guarda: se já houver execução 'contratos' em sync_runs, PARA. Apagar essas
-- linhas é DELETE em tabela compartilhada — decidir com o Pedro antes.
-- Aplicar numa transação só (apply_migration).
-- =====================================================================
do $$
begin
  if exists (select 1 from public.sync_runs where job_type = 'contratos') then
    raise exception 'Rollback CT-2: há execuções contratos em sync_runs — decidir com o Pedro antes';
  end if;
end
$$;

drop function if exists public.contratos_registrar_falha(uuid, text);
drop function if exists public.contratos_gravar_detalhe(uuid, jsonb);
drop function if exists public.contratos_registrar_lista(jsonb, boolean);
drop function if exists public.contratos__aplicar_cabecalho(uuid, jsonb, boolean);
drop function if exists public.contratos__int(text);
drop function if exists public.contratos__dt(text);

drop table if exists public.contratos_versao;
drop table if exists public.contratos;

delete from public.sync_settings where job_name = 'sync-contratos';

alter table public.sync_runs drop constraint sync_runs_job_type_check;
alter table public.sync_runs add constraint sync_runs_job_type_check
  check (job_type = any (array[
    'requisicoes'::text, 'pedidos'::text, 'bicephalous'::text, 'despesas'::text,
    'docfin_despesas'::text, 'nfe'::text, 'intercompany'::text, 'lote'::text,
    'produtos'::text, 'laudos'::text, 'reqmat'::text, 'estoque'::text,
    'parcelas_pagar'::text, 'nfse_adn'::text, 'nf_saida'::text, 'envio_aprovacao'::text]));
