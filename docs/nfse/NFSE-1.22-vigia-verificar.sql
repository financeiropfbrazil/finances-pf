-- NFSE-1.22 — conferência (só leitura).
select
  (select count(*) from public.compras_pedidos) as fingerprint_pedidos,
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'nfse_boleto_entrega_acao_check') as regra_acao,           -- boleto, fila, canceladas
  (select pg_get_constraintdef(oid) from pg_constraint where conname = 'nfse_boleto_entrega_resultado_check') as regra_resultado, -- + nota_cancelada
  has_function_privilege('anon', 'public.nfse_vigia_cancelada(text)', 'execute') as anon_executa,                -- false
  has_function_privilege('authenticated', 'public.nfse_vigia_cancelada(text)', 'execute') as authenticated_executa, -- false
  has_function_privilege('service_role', 'public.nfse_vigia_cancelada(text)', 'execute') as service_role_executa,   -- true
  (select prosecdef from pg_proc where oid = 'public.nfse_vigia_cancelada(text)'::regprocedure) as security_definer, -- false
  public.nfse_vigia_cancelada()->'resumo' as resumo;  -- em 01/12/2026: total 6, cancelada_e_lancada 4, provavel_alarme_falso 2, em_aberto 2
