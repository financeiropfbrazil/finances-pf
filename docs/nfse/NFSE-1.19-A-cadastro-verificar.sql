-- NFSE-1.19-A — VERIFICAR (só leitura). Antes da 1.19-A (30/11/2026): 1.734 notas; lancada_nfse 1.308,
-- lancada_outra_especie 12, nao_lancada 176, sem_dado_alvo 238; 1.320 ligadas com md5 7127c9d21fa459f420789bfaaa2d4b8f.
-- Esperado depois: lancada_nfse +9, nao_lancada −9; 9 linhas 'numero_mesmo_cadastro' (Maria Tereza); as ligadas de
-- antes com o mesmo md5 (nenhuma mudou); security_invoker = on; ACL só postgres, service_role, klaus_readonly.
-- View final aplicada em 30/11 (versão 2): md5(pg_get_viewdef) = adfb54e131826ab9fd7265b98dd68a81.
select 'por_situacao' item, string_agg(situacao_alvo||'='||n, ', ' order by situacao_alvo) valor
  from (select situacao_alvo, count(*) n from public.v_nfse_recebida group by 1) s
union all
select 'linhas_e_unicas', count(*)||' / '||count(distinct chave_acesso) from public.v_nfse_recebida
union all
select 'md5_ligadas_antes', md5(string_agg(chave_acesso||'|'||situacao_alvo||'|'||coalesce(alvo_chave_docfin::text,'')||'|'||coalesce(alvo_vinculo,'')||'|'||coalesce(alvo_cnpj,''), ',' order by chave_acesso))
  from public.v_nfse_recebida where alvo_vinculo is not null and alvo_vinculo <> 'numero_mesmo_cadastro'
union all
select 'mesmo_cadastro', count(*)||' — '||string_agg(left(prestador_nome,20)||' '||numero||' → '||alvo_cnpj||' DocFin '||alvo_chave_docfin, ' | ' order by numero)
  from public.v_nfse_recebida where alvo_vinculo = 'numero_mesmo_cadastro'
union all
select 'opcoes', (select reloptions::text from pg_class where oid='public.v_nfse_recebida'::regclass)
union all
select 'acl', (select string_agg(distinct grantee, ',') from information_schema.role_table_grants where table_schema='public' and table_name='v_nfse_recebida');
