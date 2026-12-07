-- NFSE-1.21 — conferência (só leitura).
select
  (select count(*) from public.compras_pedidos) as fingerprint_pedidos,
  (select data_type || ' default ' || column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'nfse_boleto_entrega' and column_name = 'acao') as coluna_acao,
  (select count(*) from public.nfse_boleto_entrega where acao = 'boleto') as registros_antigos_como_boleto,
  has_function_privilege('anon', 'public.nfse_fila_lancamento()', 'execute') as anon_executa,              -- false
  has_function_privilege('authenticated', 'public.nfse_fila_lancamento()', 'execute') as authenticated_executa, -- false
  has_function_privilege('service_role', 'public.nfse_fila_lancamento()', 'execute') as service_role_executa,   -- true
  (select prosecdef from pg_proc where oid = 'public.nfse_fila_lancamento()'::regprocedure) as security_definer, -- false
  jsonb_array_length(public.nfse_fila_lancamento()->'notas') as notas_na_fila;
