-- =====================================================================
-- NFSE-1.19-C — Notas de Serviço: dizer na tela quando cada espelho do Alvo foi lido
-- Projeto: hbtggrbauguukewiknew. OK do Pedro: "sim, pode seguir com a C" (30/11/2026). Prompt: docs/nfse/NFSE-1.19-PROMPT.md.
-- Problema (causa 1 do prompt): a lista da Microsoft 269223102 foi carregada às 11h25, antes da leitura do contas a pagar
--   das 11h35 — a nota parecia "não lançada" sem nada na tela que dissesse a hora da leitura.
-- Solução: nfse_recebidas_listar devolve titulos_lidos_em (max fin_parcelas_pagar.sincronizado_em) e lancamentos_lidos_em
--   (max rastreio_nf.carregado_em, filial 1.01); nfse_recebida_detalhe ganha lancamentos_lidos_em em meta (titulos_lidos_em
--   já existia). Só campos novos no retorno — nada muda nas linhas nem nos indicadores.
-- Feito como troca sobre a própria definição em produção, com md5 e contagem do trecho conferidos.
-- Rollback: NFSE-1.19-C-leituras-rollback.sql.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
end $$;

-- Campos novos no retorno
do $$
declare
  d text;
  n int;
begin
  d := pg_get_functiondef('public.nfse_recebidas_listar(date,date,text,text[],text[],text,integer,integer)'::regprocedure);
  if md5(d) <> 'a8afa5c9b322ac72ce89f9170b33b476' then
    raise exception 'public.nfse_recebidas_listar mudou (md5 %) — conferir antes de aplicar', md5(d);
  end if;
  n := (length(d) - length(replace(d, $t$'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$, ''))) / length($t$'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$);
  if n <> 1 then
    raise exception 'public.nfse_recebidas_listar: % ocorrência(s) do trecho, esperado 1', n;
  end if;
  execute replace(d, $t$'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),
    'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$);  -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos

  d := pg_get_functiondef('public.nfse_recebida_detalhe(text)'::regprocedure);
  if md5(d) <> '313a5dcd7307a985e806b8087a6f503d' then
    raise exception 'public.nfse_recebida_detalhe mudou (md5 %) — conferir antes de aplicar', md5(d);
  end if;
  n := (length(d) - length(replace(d, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),$t$, ''))) / length($t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),$t$);
  if n <> 1 then
    raise exception 'public.nfse_recebida_detalhe: % ocorrência(s) do trecho, esperado 1', n;
  end if;
  execute replace(d, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),$t$, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
      'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),$t$);  -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos

end $$;
