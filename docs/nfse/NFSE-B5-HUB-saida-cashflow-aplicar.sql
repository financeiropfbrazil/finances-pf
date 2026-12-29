-- =====================================================================
-- RODAR NO FINANCIAL HUB (hbtggrbauguukewiknew)
-- NFSE-B5 — Saída dos boletos conferidos para o Cashflow (projeto vlapuzuwimxgufgwfxws). Só leitura para quem busca.
-- A Edge exportar-boletos-cashflow chama boleto_cashflow_lista() e registra cada busca em boleto_cashflow_log.
-- SÓ SAI: parcela ligada ao boleto; valor pelo líquido; beneficiário e pagador conferidos; em aberto no Alvo; e com o
-- vencimento do boleto E a data programada (prorrogação) de hoje em diante. Data programada que já passou = provavelmente
-- paga no banco e sem baixa no Alvo: não sai, para não virar pagamento em dobro.
-- Desligar: update public.sync_settings set enabled = false, paused_reason = '...' where job_name = 'exportar-boletos-cashflow';
-- =====================================================================
do $guarda$
begin
  if to_regclass('public.v_boleto_parcela') is null then
    raise exception 'Este arquivo é do Financial Hub, com a NFSE-B3 aplicada. Confira o projeto.';
  end if;
  if to_regclass('public.boleto_cashflow_log') is not null then
    raise exception 'boleto_cashflow_log já existe: este arquivo já foi rodado.';
  end if;
end $guarda$;

create table public.boleto_cashflow_log (
  id          bigint generated always as identity primary key,
  criado_em   timestamptz not null default now(),
  resultado   text        not null check (resultado in ('entregue', 'erro')),
  quantidade  integer,
  valor_total numeric(15, 2),
  detalhe     text,
  versao      text
);
create index boleto_cashflow_log_criado_idx on public.boleto_cashflow_log (criado_em desc);
alter table public.boleto_cashflow_log enable row level security;
revoke all on table public.boleto_cashflow_log from anon, authenticated, klaus_readonly;
revoke all on sequence public.boleto_cashflow_log_id_seq from anon, authenticated;

create function public.boleto_cashflow_lista()
returns jsonb
language sql stable set search_path to 'public'
as $fn$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date as d),
  sai as (
    select v.* from public.v_boleto_parcela v, hoje
     where v.pronta and v.classe_pagamento = 'aberto' and not v.valor_pelo_bruto
       and v.codigo_barras ~ '^\d{44}$'
       and v.vencimento_boleto >= hoje.d
       and coalesce(v.data_prorrogacao, v.data_vencimento) >= hoje.d
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'total', (select count(*) from sai),
    'valor_total', (select coalesce(sum(valor_boleto), 0) from sai),
    'boletos', (select coalesce(jsonb_agg(jsonb_build_object(
        'filial', codigo_empresa_filial, 'chave_docfin', chave_docfin, 'sequencia', sequencia, 'parcial', parcial,
        'numero', numero_parcela, 'fornecedor', fornecedor, 'fornecedor_doc', fornecedor_doc,
        'valor', valor_boleto, 'vencimento_boleto', vencimento_boleto, 'vencimento_alvo', data_vencimento,
        'programado_para', data_prorrogacao, 'vencimento_diverge', vencimento_diverge,
        'linha', linha_digitavel, 'codigo_barras', codigo_barras)
      order by vencimento_boleto, chave_docfin, sequencia), '[]'::jsonb) from sai));
$fn$;
revoke execute on function public.boleto_cashflow_lista() from public, anon, authenticated;
grant  execute on function public.boleto_cashflow_lista() to service_role;

insert into public.sync_settings (job_name, enabled, schedule_cron)
values ('exportar-boletos-cashflow', true, 'sob demanda: o Cashflow busca a cada 5 min');

select l->>'total' as sairiam_agora, l->>'valor_total' as valor_total, l->>'titulos_lidos_em' as titulos_lidos_em
  from (select public.boleto_cashflow_lista() as l) x;
