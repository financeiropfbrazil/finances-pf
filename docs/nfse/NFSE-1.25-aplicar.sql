-- =====================================================================
-- NFSE-1.25 / NFE-22 — classe × CC e itens do lançamento no detalhe da NFS-e e da NF-e (etapa 3)
-- As RPCs nfse_recebida_detalhe e nfe_recebida_detalhe passam a devolver, dentro de "movestq", as listas
-- "rateio" (classe com nome de classes_rec_desp; CC com nome de cost_centers.erp_code — NÃO rh_centros_custo)
-- e "itens", só da chave do lançamento daquela nota (guardados pela NFSE-1.23 em rastreio_nf_rateio/_item).
-- O corpo novo é o atual com um trecho inserido logo depois do bloco "select to_jsonb(r) into v_movestq ...
-- end if;". Travas: md5 do corpo de antes, trecho-âncora único, md5 do corpo novo = o revisado em 17/12/2026.
-- Compatível: a tela antiga ignora as chaves novas. Rollback: NFSE-1.25-rollback.sql (corpos de antes).
-- md5 antes  → depois:  nfse_recebida_detalhe 1e9270aecb74684361263996d51f4ce2 → e717a0820736fc51a8982d3df0623801
--                       nfe_recebida_detalhe  74fa7dda3ea7825abf1c43ac8c1beab7 → 9c422ce5768d60d90fd39aea5db02208
-- =====================================================================
begin;
set local lock_timeout = '5s';

do $do$
declare
  t      constant text := $t$

  -- NFSE-1.25 / NFE-22: classe × CC e itens do lançamento (guardados pela NFSE-1.23), só desta chave
  if v_movestq is not null then
    v_movestq := v_movestq || jsonb_build_object(
      'rateio', (select coalesce(jsonb_agg(jsonb_build_object(
                   'ordem_classe', rt.ordem_classe, 'codigo_classe', rt.codigo_classe,
                   'nome_classe', (select cl.nome from public.classes_rec_desp cl where cl.codigo = rt.codigo_classe limit 1),
                   'valor_classe', rt.valor_classe, 'percentual_classe', rt.percentual_classe,
                   'ordem_rateio', rt.ordem_rateio, 'codigo_centro_ctrl', rt.codigo_centro_ctrl,
                   'nome_centro_ctrl', (select ccu.name from public.cost_centers ccu where ccu.erp_code = rt.codigo_centro_ctrl limit 1),
                   'percentual', rt.percentual, 'valor', rt.valor)
                 order by rt.ordem_classe, rt.ordem_rateio), '[]'::jsonb)
                 from public.rastreio_nf_rateio rt
                where rt.codigo_empresa_filial = '1.01' and rt.chave_movestq = (v_movestq->>'chave_movestq')::bigint),
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                  'sequencia', it.sequencia, 'codigo_produto', it.codigo_produto, 'nome_produto', it.nome_produto,
                  'item_servico', it.item_servico, 'codigo_nat_operacao', it.codigo_nat_operacao,
                  'codigo_tribut_a', it.codigo_tribut_a, 'codigo_tribut_b', it.codigo_tribut_b,
                  'config_pis', it.config_pis, 'config_cofins', it.config_cofins,
                  'quantidade', it.quantidade, 'valor_produto', it.valor_produto, 'pedido_numero', it.pedido_numero)
                order by it.sequencia), '[]'::jsonb)
                from public.rastreio_nf_item it
               where it.codigo_empresa_filial = '1.01' and it.chave_movestq = (v_movestq->>'chave_movestq')::bigint));
  end if;$t$;
  ancora constant text := 'select to_jsonb(r) into v_movestq from public.rastreio_nf r';
  f      record;
  v_def  text;
  v_pos  int;
  v_rel  int;
  v_novo text;
begin
  if (select count(*) from public.compras_pedidos) < 2500 then
    raise exception 'pré-voo: banco errado?';
  end if;
  if to_regclass('public.rastreio_nf_rateio') is null or to_regclass('public.rastreio_nf_item') is null
     or to_regclass('public.classes_rec_desp') is null or to_regclass('public.cost_centers') is null then
    raise exception 'pré-voo: falta tabela da NFSE-1.23 ou de nomes';
  end if;
  for f in
    select * from (values
      ('public.nfse_recebida_detalhe(text)'::regprocedure, '1e9270aecb74684361263996d51f4ce2'::text, 'e717a0820736fc51a8982d3df0623801'::text),
      ('public.nfe_recebida_detalhe(uuid)'::regprocedure,  '74fa7dda3ea7825abf1c43ac8c1beab7'::text, '9c422ce5768d60d90fd39aea5db02208'::text)
    ) v(fn, md5_antes, md5_depois)
  loop
    v_def := pg_get_functiondef(f.fn);
    if md5(v_def) <> f.md5_antes then
      raise exception 'pré-voo: corpo de % mudou desde 17/12/2026 (md5 %) — reler antes', f.fn, md5(v_def);
    end if;
    if (length(v_def) - length(replace(v_def, ancora, ''))) / length(ancora) <> 1 then
      raise exception 'pré-voo: trecho-âncora não aparece exatamente uma vez em %', f.fn;
    end if;
    -- insere o trecho logo depois do "end if;" que fecha o bloco do to_jsonb(r)
    v_pos  := strpos(v_def, ancora);
    v_rel  := strpos(substr(v_def, v_pos), 'end if;');
    v_novo := substr(v_def, 1, v_pos + v_rel + 5) || t || substr(v_def, v_pos + v_rel + 6);
    if md5(v_novo) <> f.md5_depois then
      raise exception 'corpo novo de % não é o revisado (md5 %)', f.fn, md5(v_novo);
    end if;
    execute v_novo;
    if md5(pg_get_functiondef(f.fn)) <> f.md5_depois then
      raise exception 'conferência: corpo gravado de % difere do revisado', f.fn;
    end if;
    if has_function_privilege('anon', f.fn, 'execute') then
      raise exception 'conferência: anon com EXECUTE em %', f.fn;
    end if;
    if not (select p.prosecdef from pg_proc p where p.oid = f.fn) then
      raise exception 'conferência: % perdeu SECURITY DEFINER', f.fn;
    end if;
  end loop;
end $do$;

commit;
