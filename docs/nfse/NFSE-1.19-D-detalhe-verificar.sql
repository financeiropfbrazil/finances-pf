-- NFSE-1.19-D — VERIFICAR (só leitura): a função mudou só nos dois trechos e segue SECURITY DEFINER com o mesmo ACL.
-- O tempo é medido como usuário comum (o gate exige auth.uid()), ver o diário do PLANO-NFSE de 30/11/2026.
select p.prosecdef,
       array_to_string(p.proacl, ',') acl,
       pg_get_functiondef(p.oid) like '%pend as materialized (%' pend_materializada,
       pg_get_functiondef(p.oid) like '%coalesce(n.alvo_cnpj, n.prestador_doc)%' parcelas_pelo_titulo,
       md5(pg_get_functiondef(p.oid)) md5
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'nfse_recebida_detalhe';
