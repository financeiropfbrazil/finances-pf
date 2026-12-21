-- =====================================================================
-- NFSE-L8-A — conferência (só leitura). Rodar depois do aplicar.
-- =====================================================================
-- 1. Catálogo: corpo, dono, SECURITY DEFINER, ACL e comentário.
select p.proname, md5(p.prosrc) as md5_corpo, pg_get_userbyid(p.proowner) as dono, p.prosecdef, p.proacl::text as acl,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       obj_description(p.oid) as comentario
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname in ('nfse_fila_lancamento', 'nfse_lancar_lista');
-- esperado: fila 34cc18fb334700286591acd828b77400, sem anon/authenticated, com service_role; lista 87f856fd6216bb1e8c0a5d1c1c81162c, secdef, authenticated sim, anon não.

-- 2. Fila (como a Edge chama, papel postgres/service): quantas, com e sem boleto, situação.
select jsonb_array_length(f->'notas') as notas,
       (select jsonb_object_agg(k, n) from (select (x->>'sem_boleto') || '/' || (x->>'situacao') k, count(*) n
                                              from jsonb_array_elements(f->'notas') x group by 1) s) as por_tipo
  from (select public.nfse_fila_lancamento() f) q;

-- 3. Lista como usuária sem is_admin com o papel (viviane.brambilla): sem 'falta_anexo'.
select set_config('request.jwt.claims', '{"sub":"7ba174b6-f430-4b59-9904-dc797362d19d","role":"authenticated"}', true);
set local role authenticated;
select (select jsonb_object_agg(k, n) from (select x->>'situacao' k, count(*) n
                                              from jsonb_array_elements(public.nfse_lancar_lista(null)->'notas') x group by 1) s) as situacoes;
