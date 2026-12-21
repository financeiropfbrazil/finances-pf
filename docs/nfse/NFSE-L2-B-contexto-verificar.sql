-- =====================================================================
-- NFSE-L2-B — conferência depois de aplicar. Rodar bloco a bloco. Só leitura (os blocos 3 a 6 desfazem tudo).
-- =====================================================================

-- 1) Catálogo: existe, SECURITY DEFINER, ACL só postgres/authenticated/service_role, anon sem EXECUTE.
select p.oid::regprocedure as funcao, p.prosecdef as security_definer, pg_get_userbyid(p.proowner) as dono,
       p.proacl::text as acl,
       has_function_privilege('anon', p.oid, 'execute')          as anon_executa,          -- esperado: false
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa, -- esperado: true
       obj_description(p.oid, 'pg_proc') as comentario
  from pg_proc p where p.oid = to_regprocedure('public.nfse_lancar_contexto(text)');

-- 2) Sem usuário (SQL Editor / MCP): o gate recusa. Esperado: ERRO 42501 "Sem permissão para Notas de Serviço".
select public.nfse_lancar_contexto('35290052266494923000155000000000191826128589544130');

-- 3) Como usuária SEM is_admin e COM compras.nfse.access (viviane.brambilla).
--    Esperado (SPSP 1918, 21/12/2026): retenção ISS 982,06 · IRRF 196,41 · INSS 2.160,53 · PIS/COFINS/CSLL 913,31 ·
--    total 4.252,31 · confere = true; contrato 000000024 com parcela sugerida 4 e rateio de referência da nota 1095
--    (21.12 Serviços de limpeza geral × 00010.00002.00001 Administrativo, 100%). Chave inexistente → nulo.
select set_config('request.jwt.claims', '{"sub":"7ba174b6-f430-4b59-9904-dc797362d19d","role":"authenticated"}', true);
set local role authenticated;
select c->'retencao' as retencao,
       c->'contratos'->0->>'numero' as contrato, c->'contratos'->0->>'parcela_sugerida' as parcela,
       c->'contratos'->0->'rateio_referencia' as rateio_ref,
       public.nfse_lancar_contexto('nao-existe') is null as inexistente_nulo
  from (select public.nfse_lancar_contexto('35290052266494923000155000000000191826128589544130') as c) z;

-- 4) Como usuária SEM a permissão (bianca.goncalves, só Requisitante). Esperado: ERRO 42501.
select set_config('request.jwt.claims', '{"sub":"e4c1149d-bddd-464e-b2a5-81541ccf69f2","role":"authenticated"}', true);
set local role authenticated;
select public.nfse_lancar_contexto('35290052266494923000155000000000191826128589544130');

-- 5) Como anon. Esperado: ERRO "permission denied for function nfse_lancar_contexto".
set local role anon;
select public.nfse_lancar_contexto('35290052266494923000155000000000191826128589544130');

-- 6) Tempo de uma chamada (como o Pedro, admin). Esperado: bem abaixo de 1 s.
select set_config('request.jwt.claims', '{"sub":"0b52e262-2fd2-4e84-b414-456b8eb6df65","role":"authenticated"}', true);
set local role authenticated;
explain (analyze, timing off, summary on, costs off) select public.nfse_lancar_contexto('35290052266494923000155000000000191826128589544130');
