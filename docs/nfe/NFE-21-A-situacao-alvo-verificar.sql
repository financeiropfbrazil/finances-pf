-- NFE-21-A — conferência (só leitura). Rodar como está no SQL editor ou pelo MCP.
select
  (select count(*) from public.compras_pedidos) as fingerprint_pedidos,
  has_function_privilege('anon', 'public.nfe_no_alvo_base(date,date)', 'execute') as anon_base,                       -- false
  has_function_privilege('authenticated', 'public.nfe_no_alvo_base(date,date)', 'execute') as auth_base,              -- false
  has_function_privilege('authenticated', 'public.nfe_situacao_alvo_export(date,date)', 'execute') as auth_export,    -- false
  has_function_privilege('service_role', 'public.nfe_situacao_alvo_export(date,date)', 'execute') as sr_export,      -- true
  has_function_privilege('authenticated', 'public.compras_nfe_no_alvo(date,date)', 'execute') as auth_tela,          -- true (como antes)
  has_function_privilege('anon', 'public.compras_nfe_no_alvo(date,date)', 'execute') as anon_tela,                   -- false (como antes)
  (select jsonb_object_agg(situacao, n) from (select situacao, count(*) n
     from public.nfe_situacao_alvo_export('2026-11-01', '2026-11-30') group by 1) x) as novembro;
     -- em 01/12/2026 (ensaio): lancada 127, nao_encontrada 33, sem_como_saber 4 (164 NF-e)
