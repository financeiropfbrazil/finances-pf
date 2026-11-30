-- =====================================================================
-- NFSE-1.19-D — ROLLBACK (NFSE-1.19-D-detalhe-aplicar.sql): troca inversa nos dois trechos de nfse_recebida_detalhe.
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
  if md5(d) <> '1e9270aecb74684361263996d51f4ce2' then
    raise exception 'nfse_recebida_detalhe mudou (md5 %) — conferir antes de aplicar', md5(d);
  end if;
  n := (length(d) - length(replace(d, $t$), pend as materialized ($t$, ''))) / length($t$), pend as materialized ($t$);
  if n <> 1 then
    raise exception 'nfse_recebida_detalhe: % ocorrência(s) de um trecho, esperado 1', n;
  end if;
  d := replace(d, $t$), pend as materialized ($t$, $t$), pend as ($t$);
  n := (length(d) - length(replace(d, $t$   where f.cpf_cnpj_entidade = coalesce(n.alvo_cnpj, n.prestador_doc)
     and ltrim(f.doc_numero, '0') = ltrim(coalesce(n.alvo_doc_numero, n.numero), '0')$t$, ''))) / length($t$   where f.cpf_cnpj_entidade = coalesce(n.alvo_cnpj, n.prestador_doc)
     and ltrim(f.doc_numero, '0') = ltrim(coalesce(n.alvo_doc_numero, n.numero), '0')$t$);
  if n <> 1 then
    raise exception 'nfse_recebida_detalhe: % ocorrência(s) de um trecho, esperado 1', n;
  end if;
  d := replace(d, $t$   where f.cpf_cnpj_entidade = coalesce(n.alvo_cnpj, n.prestador_doc)
     and ltrim(f.doc_numero, '0') = ltrim(coalesce(n.alvo_doc_numero, n.numero), '0')$t$, $t$   where f.cpf_cnpj_entidade = n.prestador_doc and ltrim(f.doc_numero, '0') = ltrim(n.numero, '0')$t$);
  execute d;  -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos
end $$;
