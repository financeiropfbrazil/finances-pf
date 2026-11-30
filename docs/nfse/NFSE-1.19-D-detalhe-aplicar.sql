-- =====================================================================
-- NFSE-1.19-D — Correção (Pedro, 30/11/2026, print da Maria Tereza nº 2): o detalhe da nota não abre
-- Projeto: hbtggrbauguukewiknew. Nova tarefa (não altera as partes A/B1/C já registradas).
-- Problema: nfse_recebida_detalhe levava 8,6 s (Maria Tereza 2) e 10,1 s (Telefônica 2476827) para usuário comum —
--   acima do statement_timeout de 8 s do papel authenticated; a tela ficava em "Carregando" (o React Query tenta 3 vezes).
-- Causa: a CTE pend (NFSE-1.11-C, outras notas não lançadas do mesmo fornecedor) lê a v_nfse_recebida inteira e só é
--   usada dentro de uma subconsulta por pedido candidato; o Postgres a embutia e recalculava a view (~0,85 s) a cada
--   linha. Problema antigo — a view ficou ~7% mais lenta hoje, o que pode ter empurrado notas para além dos 8 s.
-- Solução 1: pend AS MATERIALIZED — calculada uma vez. Testado em cópia temporária: as duas notas juntas 2,3 s; resposta
--   idêntica (md5) em 7 notas, 3 delas com pedidos candidatos (CEIME 2430, Alfacont 1, WT 2007).
-- Solução 2: as parcelas do detalhe eram buscadas pelo CNPJ da nota e pelo número da nota — nos vínculos por outro
--   documento ou outro número (1.2-B citado, 1.18 outra filial/sem ano, 1.19-A mesmo cadastro) a etapa DocFin vinha sem
--   parcela. Agora pelo documento e número do título achado (alvo_cnpj / alvo_doc_numero, que caem no CNPJ e no número da
--   nota quando nulos). Testado: vínculo por número igual (1→1); Maria Tereza 2 0→1; Hora Park 3613133 e Strattner
--   30230/30540 (outra filial) 0→1; Telefônica sem título 0→0.
-- Rollback: NFSE-1.19-D-detalhe-rollback.sql.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
end $$;

do $$
declare
  d text;
  n int;
begin
  d := pg_get_functiondef('public.nfse_recebida_detalhe(text)'::regprocedure);
  if md5(d) <> 'f656ee0f23e77fd59ed792da11645ba6' then
    raise exception 'nfse_recebida_detalhe mudou (md5 %) — conferir antes de aplicar', md5(d);
  end if;
  n := (length(d) - length(replace(d, $t$), pend as ($t$, ''))) / length($t$), pend as ($t$);
  if n <> 1 then
    raise exception 'nfse_recebida_detalhe: % ocorrência(s) de um trecho, esperado 1', n;
  end if;
  d := replace(d, $t$), pend as ($t$, $t$), pend as materialized ($t$);
  n := (length(d) - length(replace(d, $t$   where f.cpf_cnpj_entidade = n.prestador_doc and ltrim(f.doc_numero, '0') = ltrim(n.numero, '0')$t$, ''))) / length($t$   where f.cpf_cnpj_entidade = n.prestador_doc and ltrim(f.doc_numero, '0') = ltrim(n.numero, '0')$t$);
  if n <> 1 then
    raise exception 'nfse_recebida_detalhe: % ocorrência(s) de um trecho, esperado 1', n;
  end if;
  d := replace(d, $t$   where f.cpf_cnpj_entidade = n.prestador_doc and ltrim(f.doc_numero, '0') = ltrim(n.numero, '0')$t$, $t$   where f.cpf_cnpj_entidade = coalesce(n.alvo_cnpj, n.prestador_doc)
     and ltrim(f.doc_numero, '0') = ltrim(coalesce(n.alvo_doc_numero, n.numero), '0')$t$);
  execute d;  -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos
end $$;
