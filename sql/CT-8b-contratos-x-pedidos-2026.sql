-- CT-8b — Fornecedores com contrato no módulo CT: valor mensal do contrato × pedidos de compra de 2026, mês a mês (SÓ LEITURA)
-- PLANO-CONTRATOS.md §0 / §8 (08/12/2026). Não grava nada.
--
-- Contrato (por fornecedor = raiz do CNPJ; soma dos contratos do fornecedor):
--   * entram os contratos no Alvo que não estão Cancelados (Ativo, Em Espera, Proposta); o excluído no Alvo fica fora;
--   * valor mensal = parcela típica (mediana de ParcPagContratoChildList.Valor) da versão mais recente;
--     contrato sem parcelas (ex.: 045, Proposta) = valor atual / 12; contrato de parcela única (ex.: 036) = pontual, sem mensal.
-- Pedidos (compras_pedidos, mesmo fornecedor pela raiz do CNPJ):
--   * só aprovados (aprovado = 'Total'), sem Cancelado, sem excluído no Alvo / erro de envio / em envio;
--   * cada pedido é distribuído pelo VENCIMENTO das suas parcelas (pedido de serviço costuma cobrir vários meses:
--     pedido anual de 12 parcelas, ou um pedido por parcela criado de uma vez); sem parcelas = 1º vencimento, senão a data do pedido;
--   * moeda estrangeira (USD 0000002 / EUR 0000003) × valor_cambio do pedido; moeda nula = tratada como R$ (todos os
--     fornecedores com contrato são nacionais, salvo a ANTROPIC, que tem moeda informada);
--   * pedidos emitidos desde 2025 entram se a parcela vence em 2026.
-- Período da comparação: jan–nov/2026 (11 meses fechados; média = ÷ 11; contrato × 11). Dezembro ainda está em aberto
--   e sai em coluna própria (dez_parcial), só com o que já vence/foi lançado.
-- Referência: títulos a pagar do Alvo (fin_parcelas_pagar) por competência jan–nov/2026, sem projeção e sem impostos —
--   mostra o que foi faturado, inclusive o que é pago SEM pedido.

with ctr as (
  select c.numero_alvo, c.status, c.codigo_entidade, c.valor_atual, e.nome,
         regexp_replace(coalesce(e.cnpj, ''), '\D', '', 'g') as d,
         (select count(*) from jsonb_array_elements(v.payload_alvo -> 'ParcPagContratoChildList')) as n_parc,
         (select percentile_disc(0.5) within group (order by (x ->> 'Valor')::numeric)
            from jsonb_array_elements(v.payload_alvo -> 'ParcPagContratoChildList') x) as parc_tipica
    from public.contratos c
    join lateral (select cv.payload_alvo from public.contratos_versao cv
                   where cv.contrato_id = c.id order by cv.versao desc limit 1) v on true
    left join public.compras_entidades_cache e on e.codigo_entidade = c.codigo_entidade
   where c.ausente_desde is null and c.status <> 'Cancelado'
),
ctr2 as (
  select *, case when length(d) = 14 then 'J' || left(d, 8) when length(d) = 11 then 'F' || d else 'C' || codigo_entidade end as grp,
         case when n_parc = 0 then round(valor_atual / 12, 2)
              when n_parc = 1 then null
              else parc_tipica end as mensal
    from ctr
),
forn as (
  select grp, max(nome) as fornecedor, string_agg(distinct codigo_entidade, ', ') as codigos,
         string_agg(right(numero_alvo, 3) || ' ' || status || ' ' ||
                    coalesce('R$ ' || to_char(mensal, 'FM999G999G990D00') || '/mês', 'pontual'), '; ' order by numero_alvo) as contratos,
         round(sum(mensal), 2) as contrato_mensal, sum(valor_atual) as contrato_valor_atual
    from ctr2 group by grp
),
ped as (
  select p.*, case when length(dd) = 14 then 'J' || left(dd, 8) when length(dd) = 11 then 'F' || dd else 'C' || p.codigo_entidade end as grp,
         case when p.codigo_ind_economico in ('0000002', '0000003') then coalesce(nullif(p.valor_cambio, 0), 1) else 1 end as fx
    from (select p.*, regexp_replace(coalesce(nullif(p.cnpj_entidade, ''), e.cnpj, ''), '\D', '', 'g') as dd
            from public.compras_pedidos p
            left join public.compras_entidades_cache e on e.codigo_entidade = p.codigo_entidade
           where p.data_pedido >= '2025-01-01') p
),
pedv as (   -- pedidos válidos dos fornecedores com contrato
  select * from ped
   where grp in (select grp from forn)
     and aprovado = 'Total' and status is distinct from 'Cancelado'
     and coalesce(status_local::text, '') not in ('excluido_alvo', 'erro_envio', 'enviando')
),
parc as (   -- uma linha por parcela do pedido (ou o pedido inteiro, se não tem parcelas)
  select pv.grp, pv.numero,
         coalesce((x ->> 'vencimento')::date, pv.primeiro_vencimento, pv.data_pedido) as venc,
         round(coalesce((x ->> 'valor')::numeric, pv.valor_total) * pv.fx, 2) as valor
    from pedv pv
    left join lateral jsonb_array_elements(case when jsonb_array_length(coalesce(pv.parcelas, '[]')) > 0 then pv.parcelas end) x on true
),
pm as (
  select grp,
         sum(valor) filter (where venc >= '2026-01-01' and venc < '2026-02-01') as jan,
         sum(valor) filter (where venc >= '2026-02-01' and venc < '2026-03-01') as fev,
         sum(valor) filter (where venc >= '2026-03-01' and venc < '2026-04-01') as mar,
         sum(valor) filter (where venc >= '2026-04-01' and venc < '2026-05-01') as abr,
         sum(valor) filter (where venc >= '2026-05-01' and venc < '2026-06-01') as mai,
         sum(valor) filter (where venc >= '2026-06-01' and venc < '2026-07-01') as jun,
         sum(valor) filter (where venc >= '2026-07-01' and venc < '2026-08-01') as jul,
         sum(valor) filter (where venc >= '2026-08-01' and venc < '2026-09-01') as ago,
         sum(valor) filter (where venc >= '2026-09-01' and venc < '2026-10-01') as set_,
         sum(valor) filter (where venc >= '2026-10-01' and venc < '2026-11-01') as out_,
         sum(valor) filter (where venc >= '2026-11-01' and venc < '2026-12-01') as nov,
         sum(valor) filter (where venc >= '2026-12-01' and venc < '2027-01-01') as dez,
         sum(valor) filter (where venc >= '2026-01-01' and venc < '2026-12-01') as total_jan_nov,
         count(distinct numero) filter (where venc >= '2026-01-01' and venc < '2027-01-01') as pedidos_2026
    from parc group by grp
),
fora as (   -- não aprovados (fora da soma), só para informação
  select grp, count(*) as n, round(sum(valor_total * fx), 2) as valor
    from ped
   where grp in (select grp from forn) and data_pedido >= '2026-01-01'
     and aprovado is distinct from 'Total' and status is distinct from 'Cancelado'
     and coalesce(status_local::text, '') not in ('excluido_alvo', 'erro_envio', 'enviando')
   group by grp
),
tit as (    -- referência: títulos faturados com competência jan–nov/2026
  select case when length(doc) = 14 then 'J' || left(doc, 8) when length(doc) = 11 then 'F' || doc else 'C' || codigo_entidade end as grp,
         round(sum(v), 2) as titulos_jan_nov, count(distinct date_trunc('month', data_competencia)) as meses_com_titulo
    from (select p.codigo_entidade, p.data_competencia,
                 p.valor_original * case when p.moeda = '0000001' then 1 else nullif(p.cotacao, 0) end as v,
                 regexp_replace(coalesce(nullif(e.cnpj, ''), p.cpf_cnpj_entidade, ''), '\D', '', 'g') as doc
            from public.fin_parcelas_pagar p
            join public.compras_entidades_cache e on e.codigo_entidade = p.codigo_entidade
           where p.projecao is distinct from 'Sim' and p.ausente_no_alvo_em is null
             and p.data_competencia >= '2026-01-01' and p.data_competencia < '2026-12-01'
             and p.especie not in ('INSS','IMP','ISS','FGTS','IRPJ','CSLL','COFIN','PIS','ICMS','IPI','I.I.','IRRF','TAXA','GARE',
                                   'GNRE','CSRF','PROV','EMP','JUR','CAR','CART','RDESP')) t
   group by 1
)
select f.fornecedor, f.codigos, f.contratos, f.contrato_mensal, f.contrato_valor_atual,
       pm.jan, pm.fev, pm.mar, pm.abr, pm.mai, pm.jun, pm.jul, pm.ago, pm.set_ as "set", pm.out_ as "out", pm.nov,
       pm.dez as dez_parcial,
       coalesce(pm.total_jan_nov, 0) as pedidos_jan_nov, coalesce(pm.pedidos_2026, 0) as qtd_pedidos_2026,
       round(coalesce(pm.total_jan_nov, 0) / 11, 2) as pedidos_media_mensal,
       round(coalesce(pm.total_jan_nov, 0) / 11 - f.contrato_mensal, 2) as dif_mensal,
       round(f.contrato_mensal * 11, 2) as contrato_11_meses,
       round(coalesce(pm.total_jan_nov, 0) - f.contrato_mensal * 11, 2) as dif_jan_nov,
       fo.n as nao_aprovados_qtd, fo.valor as nao_aprovados_valor,
       t.titulos_jan_nov, round(t.titulos_jan_nov / 11, 2) as titulos_media_mensal,
       round(t.titulos_jan_nov / 11 - f.contrato_mensal, 2) as dif_titulos_mensal, t.meses_com_titulo
  from forn f
  left join pm using (grp)
  left join fora fo using (grp)
  left join tit t using (grp)
 order by f.contrato_mensal desc nulls last;
