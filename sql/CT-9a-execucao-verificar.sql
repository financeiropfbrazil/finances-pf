-- CT-9a — conferência depois de aplicar (só leitura). Cada linha deve sair com ok = true.
with chk(item, ok) as (
  values
  ('1 tabelas criadas',
     (select count(*) = 2 from pg_class where relnamespace = 'public'::regnamespace
       and relname in ('contratos_nf', 'contratos_nf_item') and relkind = 'r')),
  ('2 RLS ligado nas duas',
     (select bool_and(relrowsecurity) from pg_class where relnamespace = 'public'::regnamespace
       and relname in ('contratos_nf', 'contratos_nf_item'))),
  ('3 só policies de SELECT para admin',
     (select count(*) = 2 and bool_and(cmd = 'SELECT') from pg_policies where schemaname = 'public'
       and tablename in ('contratos_nf', 'contratos_nf_item'))),
  ('4 funções criadas',
     (select count(*) = 4 from pg_proc where pronamespace = 'public'::regnamespace
       and proname in ('contratos_nf_fila', 'contratos_nf_gravar', 'contratos_nf_registrar_falha', 'contrato_execucao'))),
  ('5 todas SECURITY DEFINER',
     (select bool_and(prosecdef) from pg_proc where pronamespace = 'public'::regnamespace
       and proname in ('contratos_nf_fila', 'contratos_nf_gravar', 'contratos_nf_registrar_falha', 'contrato_execucao'))),
  ('6 anon não executa nenhuma',
     not has_function_privilege('anon', 'public.contratos_nf_fila(integer, text[], integer)', 'execute')
     and not has_function_privilege('anon', 'public.contratos_nf_gravar(bigint, jsonb)', 'execute')
     and not has_function_privilege('anon', 'public.contratos_nf_registrar_falha(bigint, text)', 'execute')
     and not has_function_privilege('anon', 'public.contrato_execucao(uuid)', 'execute')),
  ('7 authenticated só executa a da tela',
     not has_function_privilege('authenticated', 'public.contratos_nf_fila(integer, text[], integer)', 'execute')
     and not has_function_privilege('authenticated', 'public.contratos_nf_gravar(bigint, jsonb)', 'execute')
     and not has_function_privilege('authenticated', 'public.contratos_nf_registrar_falha(bigint, text)', 'execute')
     and has_function_privilege('authenticated', 'public.contrato_execucao(uuid)', 'execute')),
  ('8 service_role executa as da Edge',
     has_function_privilege('service_role', 'public.contratos_nf_fila(integer, text[], integer)', 'execute')
     and has_function_privilege('service_role', 'public.contratos_nf_gravar(bigint, jsonb)', 'execute')
     and has_function_privilege('service_role', 'public.contratos_nf_registrar_falha(bigint, text)', 'execute')),
  ('9 anon sem acesso às tabelas',
     not has_table_privilege('anon', 'public.contratos_nf', 'select')
     and not has_table_privilege('anon', 'public.contratos_nf_item', 'select')),
  ('10 authenticated não escreve nas tabelas',
     not has_table_privilege('authenticated', 'public.contratos_nf', 'insert')
     and not has_table_privilege('authenticated', 'public.contratos_nf', 'update')
     and not has_table_privilege('authenticated', 'public.contratos_nf', 'delete')
     and not has_table_privilege('authenticated', 'public.contratos_nf_item', 'insert')),
  ('11 contrato_detalhe (CT-5) intacta',
     (select count(*) = 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'contrato_detalhe'))
)
select item, ok from chk order by split_part(item, ' ', 1)::int;
