-- =====================================================================
-- VND-10-A — ICMS das notas de saída na janela do Cockpit CBS (AJUSTE da VND-10)
-- PLANO-VENDAS.md §21. Pedido do Pedro em 28/11/2026 ("Sim, aprovo"; ver no
-- Cockpit se o IBS/CBS entra na base do ICMS — SEFAZ-SP e outros fiscos exigem
-- a partir de 01/01/2027). NÃO APLICAR sem o OK expresso ("pode fazer a VND-10-A").
-- =====================================================================
-- O que muda: cbs_exportar_notas_saida passa a mandar, em cada nota,
--   valor_icms       (nf_saida.valor_icms)
--   base_icms        (BaseICMS do documento do Alvo: última versão em nf_saida_versao)
--   valor_mercadoria (produto + frete + seguro + despesas − desconto)
--   valor_ipi        (nf_saida.valor_ipi)
-- Comparando a base do ICMS com a mercadoria (e o IPI), o Cockpit vê se o
-- IBS/CBS entrou na base. Nada mais muda (mesma assinatura, mesma paginação,
-- mesmas permissões: create or replace preserva o EXECUTE só do service_role).
-- A Edge exportar-notas-cbs não muda (repassa o JSON).
-- Troca só o trecho, com md5 conferido antes: se a função mudou, nada é alterado.
-- Medido antes (28/11, só leitura; fingerprint 2.563): 873 notas de saída de 2026,
-- 96 com ICMS, todas com BaseICMS no documento do Alvo.
-- Rollback: sql/VND-10-A-icms-cbs-rollback.sql
-- =====================================================================

do $$
declare
  v_def  text := pg_get_functiondef('public.cbs_exportar_notas_saida(date, text, text, bigint, integer)'::regprocedure);
  v_novo text;
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'pré-voo: compras_pedidos com menos de 2.000 linhas, projeto errado?';
  end if;
  if md5(v_def) <> '80e133cbaf011516db6148c9604ad899' then
    raise exception 'cbs_exportar_notas_saida mudou desde 28/11/2026 (md5 %): revisar o VND-10-A', md5(v_def);
  end if;
  v_novo := replace(v_def,
    $a$        'cancelada',      p.cancelada,$a$,
    $b$        'valor_icms',     p.valor_icms,
        'base_icms',      (select case when (v.payload_alvo->>'BaseICMS') ~ '^-?[0-9]+(\.[0-9]+)?$'
                                       then (v.payload_alvo->>'BaseICMS')::numeric end
                             from nf_saida_versao v where v.nf_saida_id = p.id
                            order by v.lido_em desc limit 1),
        'valor_mercadoria', coalesce(p.valor_produto, 0) + coalesce(p.valor_frete, 0) + coalesce(p.valor_seguro, 0)
                            + coalesce(p.valor_despesa, 0) - coalesce(p.valor_desconto, 0),
        'valor_ipi',      p.valor_ipi,
        'cancelada',      p.cancelada,$b$);
  if v_novo = v_def then
    raise exception 'trecho de cbs_exportar_notas_saida não encontrado';
  end if;
  execute v_novo;
end $$;
