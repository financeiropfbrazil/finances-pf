-- =====================================================================
-- NFSE-L2-A — conferência depois de aplicar. Rodar bloco a bloco. Só leitura (os blocos 3 e 4 desfazem tudo).
-- =====================================================================

-- 1) Catálogo: existe, SECURITY DEFINER, ACL só postgres/authenticated/service_role, anon sem EXECUTE.
select p.oid::regprocedure as funcao, p.prosecdef as security_definer, pg_get_userbyid(p.proowner) as dono,
       p.proacl::text as acl,
       has_function_privilege('anon', p.oid, 'execute')          as anon_executa,       -- esperado: false
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_executa, -- esperado: true
       obj_description(p.oid, 'pg_proc') as comentario
  from pg_proc p where p.oid = to_regprocedure('public.nfse_lancar_lista(date)');

-- 2) Sem usuário (SQL Editor / MCP): o gate recusa.
--    Esperado: ERRO 42501 "Sem permissão para Notas de Serviço".
select public.nfse_lancar_lista(null);

-- 3) Como usuária SEM is_admin e COM compras.nfse.access (viviane.brambilla, Operador de Compras + Analista Fiscal).
--    Esperado: devolve a lista; total = não lançadas e normais no fisco (95 em 21/12/2026); "desde" respeitado.
begin;
select set_config('request.jwt.claims', '{"sub":"7ba174b6-f430-4b59-9904-dc797362d19d","role":"authenticated"}', true);
set local role authenticated;
select jsonb_array_length(public.nfse_lancar_lista(null)->'notas')                    as todas,
       jsonb_array_length(public.nfse_lancar_lista(current_date - 90)->'notas')       as ultimos_90_dias;
rollback;

-- 4) Como usuária SEM a permissão (bianca.goncalves, só Requisitante).
--    Esperado: ERRO 42501.
begin;
select set_config('request.jwt.claims', '{"sub":"e4c1149d-bddd-464e-b2a5-81541ccf69f2","role":"authenticated"}', true);
set local role authenticated;
select public.nfse_lancar_lista(null);
rollback;

-- 5) Como anon. Esperado: ERRO "permission denied for function nfse_lancar_lista".
begin;
set local role anon;
select public.nfse_lancar_lista(null);
rollback;

-- 6) As notas do protótipo (18/12) — como o Pedro (admin), em transação desfeita.
--    Esperado (21/12/2026): SPSP 1918 → contrato 000000024 parcela 4, retenção 4.252,31, ISS retido;
--    Manuela 5 → contrato 000000047 parcela 2; Socialmed 10 → contrato 000000044 parcela 2, 1 parcela livre anterior;
--    Waters 44234 → pedido 0004451 (mesmo valor e citado), retenção 674,06; Rodrigues & Trovon 458 → a definir
--    (7 pedidos abertos; PC 3135 sem saldo); Zapsign 394979 → trava sem_pedido_nem_contrato.
--    SKA 11235/11258 não aparecem: lançadas no Alvo em 18/12 (MovEstq 23367/23368, PC 4495).
begin;
select set_config('request.jwt.claims', '{"sub":"0b52e262-2fd2-4e84-b414-456b8eb6df65","role":"authenticated"}', true);
set local role authenticated;
select e->>'prestador_nome' as fornecedor, e->>'numero' as numero, e->'retencao' as retencao, e->>'vinculo' as vinculo,
       e->'pedido'->'sugerido' as pedido, e->'pedido'->'sem_saldo' as pedidos_sem_saldo,
       e->'contrato'->'sugerido' as contrato, e->'contrato'->>'livres_anteriores' as livres_anteriores,
       e->>'trava' as trava, e->>'situacao' as situacao
  from jsonb_array_elements(public.nfse_lancar_lista(null)->'notas') e
 where e->>'prestador_nome' ~* '^(SPSP|MANUELA|SOCIALMED|SKA|WATERS|RODRIGUES|ZAPSIGN)'
   and (e->>'data_emissao') >= '2026-12-01'
 order by 1, 2;
rollback;
