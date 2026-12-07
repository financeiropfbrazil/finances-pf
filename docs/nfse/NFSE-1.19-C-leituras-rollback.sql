-- =====================================================================
-- NFSE-1.19-C — ROLLBACK (NFSE-1.19-C-leituras-aplicar.sql): tira os campos novos das 2 funções (troca inversa).
-- A tela publicada depois da C trata os campos como opcionais (mostra "—" sem eles).
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
end $$;

-- Troca inversa
do $$
declare
  d text;
  n int;
begin
  d := pg_get_functiondef('public.nfse_recebidas_listar(date,date,text,text[],text[],text,integer,integer)'::regprocedure);
  if md5(d) <> 'daab9dc8fa921125124c01a97371c9c2' then
    raise exception 'public.nfse_recebidas_listar mudou (md5 %) — conferir antes de aplicar', md5(d);
  end if;
  n := (length(d) - length(replace(d, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),
    'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$, ''))) / length($t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),
    'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$);
  if n <> 1 then
    raise exception 'public.nfse_recebidas_listar: % ocorrência(s) do trecho, esperado 1', n;
  end if;
  execute replace(d, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),
    'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$, $t$'alvo_espelho_desde', (select min(f.data_vencimento) from public.fin_parcelas_pagar f),$t$);  -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos

  d := pg_get_functiondef('public.nfse_recebida_detalhe(text)'::regprocedure);
  if md5(d) <> 'f656ee0f23e77fd59ed792da11645ba6' then
    raise exception 'public.nfse_recebida_detalhe mudou (md5 %) — conferir antes de aplicar', md5(d);
  end if;
  n := (length(d) - length(replace(d, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
      'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),$t$, ''))) / length($t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
      'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),$t$);
  if n <> 1 then
    raise exception 'public.nfse_recebida_detalhe: % ocorrência(s) do trecho, esperado 1', n;
  end if;
  execute replace(d, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
      'lancamentos_lidos_em', (select max(r.carregado_em) from public.rastreio_nf r where r.codigo_empresa_filial = '1.01'),$t$, $t$'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),$t$);  -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos

end $$;
