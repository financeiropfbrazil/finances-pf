-- NFSE-B6 — verificar (só leitura). FINANCIAL HUB. Troque o uuid pelo de um usuário real antes de rodar.
begin;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-000000000000', 'role', 'authenticated')::text, true);
select b->>'situacao' as situacao, count(*) as boletos, sum((b->>'valor_boleto')::numeric) as valor
  from jsonb_array_elements(public.boletos_painel()->'boletos') b group by 1 order by 1;
-- "enviado" tem de bater com a lista do Cashflow:
select public.boleto_cashflow_lista()->>'total' as na_lista_do_cashflow;
-- anon não executa; authenticated executa:
select has_function_privilege('anon', 'public.boletos_painel()', 'execute') as anon_deve_ser_false,
       has_function_privilege('authenticated', 'public.boletos_painel()', 'execute') as authenticated_deve_ser_true;
rollback;
