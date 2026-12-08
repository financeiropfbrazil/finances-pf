-- CT-8 — Levantamento: contratos × fornecedores recorrentes dos últimos 12 meses (SÓ LEITURA)
-- PLANO-CONTRATOS.md §0 / §8 (08/12/2026). Não grava nada: pode rodar no SQL editor ou pelo conector.
--
-- Janela: competência dez/2025 a nov/2026 (ajuste as datas em `base` para outra janela).
-- Fonte: fin_parcelas_pagar (títulos a pagar do Alvo espelhados), só entidades com e_fornecedor.
-- Fora: projeções (inclusive as parcelas CT dos contratos), títulos ausentes no Alvo, impostos/guias,
--       provisões, empréstimos/juros, cartão, reembolso de despesas e órgãos públicos.
-- Moeda estrangeira: valor_original × cotação do próprio título.
-- Agrupamento: raiz do CNPJ (8 dígitos) — matriz e filiais juntas; CPF inteiro; sem documento = código.
-- ⚠️ O espelho só tem vencimento >= 01/01/2026: dez/2025 fica incompleto (fornecedor mensal aparece com 11 meses).
-- ⚠️ valor_atual do contrato é o da vigência inteira, não o anual.

with base as materialized (
  select p.codigo_entidade, p.nome_entidade, p.especie,
         date_trunc('month', p.data_competencia)::date as mes,
         p.valor_original * case when p.moeda = '0000001' then 1 else nullif(p.cotacao, 0) end as valor_brl,
         regexp_replace(coalesce(nullif(e.cnpj, ''), p.cpf_cnpj_entidade, ''), '\D', '', 'g') as doc
    from public.fin_parcelas_pagar p
    join public.compras_entidades_cache e on e.codigo_entidade = p.codigo_entidade and e.e_fornecedor
   where p.projecao is distinct from 'Sim'
     and p.ausente_no_alvo_em is null
     and p.data_competencia between '2025-12-01' and '2026-11-30'
     and p.especie not in ('INSS','IMP','ISS','FGTS','IRPJ','CSLL','COFIN','PIS','ICMS','IPI','I.I.','IRRF','TAXA','GARE',
                           'GNRE','CSRF','PROV','EMP','JUR','CAR','CART','RDESP')
     and p.nome_entidade !~* '^(MINISTERIO|MUNICIPIO|GOVERNO|SECRETARIA|ESTADO D|TRIBUNAL|CAIXA ECONOMICA FEDERAL|RECEITA FEDERAL|PREFEITURA)'
),
b as (
  select *, case when length(doc) = 14 then 'J' || left(doc, 8)
                 when length(doc) = 11 then 'F' || doc
                 else 'C' || codigo_entidade end as grp
    from base
),
porcod as (select grp, codigo_entidade, max(nome_entidade) as nome, sum(valor_brl) as v from b group by 1, 2),
nomes  as (select distinct on (grp) grp, nome from porcod order by grp, v desc),
cods   as (select grp, string_agg(codigo_entidade, ', ' order by v desc) as cods from porcod group by 1),
esp    as (select grp, string_agg(especie, ', ' order by v desc) as especies
             from (select grp, especie, sum(valor_brl) as v,
                          row_number() over (partition by grp order by sum(valor_brl) desc) as rn
                     from b group by 1, 2) x
            where rn <= 2 group by 1),
forn   as (select grp, count(distinct mes) as meses, count(*) as titulos, round(sum(valor_brl), 2) as total,
                  round(sum(valor_brl) filter (where mes >= '2026-01-01') / 11, 2) as media_mensal_jan_nov,
                  round(sum(valor_brl) filter (where mes >= '2026-06-01'), 2) as jun_nov
             from b group by 1),
ctr    as (select case when length(d) = 14 then 'J' || left(d, 8)
                       when length(d) = 11 then 'F' || d
                       else 'C' || codigo_entidade end as grp,
                  count(*) filter (where status not in ('Cancelado', 'Encerrado')) as contratos_vigentes,
                  string_agg(right(numero_alvo, 3) || ' ' || status, '; ' order by numero_alvo desc) as contratos,
                  round(sum(valor_atual) filter (where status not in ('Cancelado', 'Encerrado')), 2) as valor_contratos
             from (select c.*, regexp_replace(coalesce(e.cnpj, ''), '\D', '', 'g') as d
                     from public.contratos c
                     left join public.compras_entidades_cache e on e.codigo_entidade = c.codigo_entidade
                    where c.ausente_desde is null) c
            group by 1)
select row_number() over (order by f.total desc) as posicao,
       n.nome as fornecedor, cd.cods as codigos, f.meses, f.titulos, f.total,
       round(100 * f.total / sum(f.total) over (), 2) as pct_do_total_da_lista,
       f.media_mensal_jan_nov, f.jun_nov, es.especies,
       coalesce(c.contratos_vigentes, 0) as contratos_vigentes, c.contratos, c.valor_contratos
  from forn f
  join nomes n using (grp)
  join cods cd using (grp)
  left join esp es using (grp)
  left join ctr c using (grp)
 where f.meses >= 6            -- recorrente; use >= 3 para incluir os ocasionais
 order by f.total desc;
