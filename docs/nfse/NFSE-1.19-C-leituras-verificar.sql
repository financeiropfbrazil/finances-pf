-- NFSE-1.19-C — VERIFICAR (só leitura): os 2 campos novos existem, as funções seguem SECURITY DEFINER e com o mesmo ACL.
select p.proname,
       p.prosecdef,
       array_to_string(p.proacl, ',') acl,
       pg_get_functiondef(p.oid) like '%lancamentos_lidos_em%' tem_lancamentos,
       pg_get_functiondef(p.oid) like '%titulos_lidos_em%' tem_titulos,
       md5(pg_get_functiondef(p.oid)) md5
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('nfse_recebidas_listar', 'nfse_recebida_detalhe')
 order by p.proname;
