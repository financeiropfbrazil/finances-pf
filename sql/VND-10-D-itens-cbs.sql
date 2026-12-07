-- =====================================================================
-- VND-10-D — Itens das notas na janela do Cockpit CBS (AJUSTE da VND-10)
-- PLANO-VENDAS.md §21. OK do Pedro em 07/12/2026 ("sim, pode seguir com a
-- fase 2"): o Cockpit quer mostrar a classificação tributária (cClassTrib) de
-- cada item da NF-e de venda e conferir a exportação (CST 410, cClassTrib
-- 410004). O débito da Receita não traz item nem classificação; o Hub tem o que
-- o Alvo gravou por item, que é o que vai para o XML.
-- =====================================================================
-- O que muda em cbs_exportar_notas_saida: cada nota leva 'itens', a lista dos
-- itens da última versão do documento do Alvo (a mesma de onde já sai a
-- base_icms), na ordem do Alvo, só com os campos do IBS/CBS:
--   seq (Sequencia), ncm (NCMNBS), cfop (CodigoNatOperacao),
--   cclasstrib (CodigoSitTributariaIBSCBS), valor (ValorTotal do item),
--   base_cbs, p_cbs, p_red_cbs (PercentualReducaoCBS), valor_cbs,
--   p_ibs_uf, p_ibs_mun (PercentualIBSCidade), valor_ibs (UF + município).
-- Campo vazio no Alvo sai fora do item (jsonb_strip_nulls, que já vale para a
-- nota). Nota sem documento lido sai com 'itens': [] (lista vazia), nunca sem
-- o campo: sem 'itens' = janela antiga.
-- Sem nome nem código de produto, sem cliente por item: nada de dado pessoal.
-- Mesma assinatura, mesma paginação (modelo, série, número), mesmas permissões
-- (create or replace preserva o EXECUTE só do service_role). A Edge não muda
-- (devolve o que a função monta). O Cockpit de hoje ignora o campo: só passa a
-- usá-lo na fase 3 (migration própria no reforma-tributaria-hub).
-- Troca só um trecho, com md5 conferido antes (corpo depois da VND-10-C).
-- Rollback: sql/VND-10-D-itens-cbs-rollback.sql
-- =====================================================================

do $$
declare
  v_def  text := pg_get_functiondef('public.cbs_exportar_notas_saida(date, text, text, bigint, integer)'::regprocedure);
  v_novo text := v_def;
  v_ant  text;
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'pré-voo: compras_pedidos com menos de 2.000 linhas, projeto errado?';
  end if;
  if md5(v_def) <> '51f3921ae7e60bc00b6310660b7bd5c1' then
    raise exception 'cbs_exportar_notas_saida mudou desde a VND-10-C (md5 %): revisar a VND-10-D', md5(v_def);
  end if;
  v_ant := v_novo;
  v_novo := replace(v_novo,
    $a$        'valor_ipi',      p.valor_ipi,$a$,
    $b$        'valor_ipi',      p.valor_ipi,
        'itens',          coalesce((
            select jsonb_agg(jsonb_build_object(
                     'seq',        case when jsonb_typeof(i.it->'Sequencia') = 'number' then i.it->'Sequencia' end,
                     'ncm',        nullif(trim(i.f->>'NCMNBS'), ''),
                     'cfop',       nullif(trim(i.it->>'CodigoNatOperacao'), ''),
                     'cclasstrib', nullif(trim(i.f->>'CodigoSitTributariaIBSCBS'), ''),
                     'valor',      case when jsonb_typeof(i.it->'ValorTotal') = 'number' then i.it->'ValorTotal' end,
                     'base_cbs',   case when jsonb_typeof(i.f->'BaseCBS') = 'number' then i.f->'BaseCBS' end,
                     'p_cbs',      case when jsonb_typeof(i.f->'PercentualCBS') = 'number' then i.f->'PercentualCBS' end,
                     'p_red_cbs',  case when jsonb_typeof(i.f->'PercentualReducaoCBS') = 'number' then i.f->'PercentualReducaoCBS' end,
                     'valor_cbs',  case when jsonb_typeof(i.f->'ValorCBS') = 'number' then i.f->'ValorCBS' end,
                     'p_ibs_uf',   case when jsonb_typeof(i.f->'PercentualIBSUF') = 'number' then i.f->'PercentualIBSUF' end,
                     'p_ibs_mun',  case when jsonb_typeof(i.f->'PercentualIBSCidade') = 'number' then i.f->'PercentualIBSCidade' end,
                     'valor_ibs',  case when jsonb_typeof(i.f->'ValorIBSUF') = 'number'
                                         and jsonb_typeof(i.f->'ValorIBSCidade') = 'number'
                                        then to_jsonb((i.f->>'ValorIBSUF')::numeric + (i.f->>'ValorIBSCidade')::numeric) end)
                   order by i.ord)
              from (select v.payload_alvo->'ItemNfChildList' as lista
                      from nf_saida_versao v where v.nf_saida_id = p.id
                     order by v.lido_em desc limit 1) u,
                   lateral (select e.it, e.it->'ItemNfFormPrecoObject' as f, e.ord
                              from jsonb_array_elements(case when jsonb_typeof(u.lista) = 'array'
                                                             then u.lista else '[]'::jsonb end)
                                   with ordinality as e(it, ord)) i
          ), '[]'::jsonb),$b$);
  if v_novo = v_ant then raise exception 'trecho (itens) não encontrado'; end if;
  execute v_novo;
end $$;
