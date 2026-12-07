-- =====================================================================
-- VND-10-C — Notas de importação na janela do Cockpit CBS (AJUSTE da VND-10)
-- PLANO-VENDAS.md §21. OK do Pedro em 07/12/2026 ("pode fazer os três": tela
-- ICMS em 2027 do Cockpit com as importações, onde o efeito do IBS/CBS na base
-- do ICMS é maior).
-- =====================================================================
-- A P&F emite a própria NF-e de entrada na importação (nf_saida.tipo_nota =
-- 'Entrada', uf = 'EX'), na mesma numeração das vendas. Hoje a janela só manda
-- as de saída. O que muda em cbs_exportar_notas_saida:
--   * a base passa a incluir as entradas do exterior (importações);
--   * cada nota leva 'tipo_nota' ('Saída' | 'Entrada'), para o Cockpit separar
--     a importação da venda (migration 016 do Cockpit, aplicada ANTES desta).
-- Mesma assinatura, mesma paginação (modelo, série, número), mesmas permissões
-- (create or replace preserva o EXECUTE só do service_role). A Edge não muda.
-- As outras entradas (devoluções e retornos de clientes) continuam fora.
-- Troca só os trechos, com md5 conferido antes (corpo depois da VND-10-A).
-- Rollback: sql/VND-10-C-importacoes-rollback.sql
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
  if md5(v_def) <> 'e9a9461883c0e639fed2bd863be51483' then
    raise exception 'cbs_exportar_notas_saida mudou desde a VND-10-A (md5 %): revisar a VND-10-C', md5(v_def);
  end if;
  v_ant := v_novo;
  v_novo := replace(v_novo,
    $a$where s.tipo_nota = 'Saída' and s.ausente_desde is null$a$,
    $b$where (s.tipo_nota = 'Saída' or (s.tipo_nota = 'Entrada' and s.uf = 'EX')) and s.ausente_desde is null$b$);
  if v_novo = v_ant then raise exception 'trecho 1 (base) não encontrado'; end if;
  v_ant := v_novo;
  v_novo := replace(v_novo,
    $a$        'valor_icms',     p.valor_icms,$a$,
    $b$        'tipo_nota',      p.tipo_nota,
        'valor_icms',     p.valor_icms,$b$);
  if v_novo = v_ant then raise exception 'trecho 2 (tipo_nota) não encontrado'; end if;
  execute v_novo;
end $$;
