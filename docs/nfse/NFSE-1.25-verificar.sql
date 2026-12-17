-- =====================================================================
-- NFSE-1.25 / NFE-22 — verificação (só leitura; o bloco 2 termina com erro proposital, que desfaz tudo).
-- =====================================================================

-- 1) Corpos, SECURITY DEFINER e acesso. Esperado: md5 e717a082… (NFS-e) e 9c422ce5… (NF-e); prosecdef true;
--    ACL {postgres, authenticated, service_role} = X; anon false.
select p.oid::regprocedure as funcao, md5(pg_get_functiondef(p.oid)) as md5, p.prosecdef, p.proacl::text,
       has_function_privilege('anon', p.oid, 'execute') as anon
from pg_proc p
where p.oid in ('public.nfse_recebida_detalhe(text)'::regprocedure, 'public.nfe_recebida_detalhe(uuid)'::regprocedure);

-- 2) Como usuário real SEM is_admin (Hugo: compras.nfse.access e compras.nfe.access) e como usuário sem nenhum dos dois
--    (beatriz.maciel). O resultado vem na mensagem do erro "VERIFICACAO {…}". Esperado:
--    k800 = 11.08 × 00010.00002.00007.00002 (ALMOXARIFADO/EXPEDICAO) 100% R$ 1.621, item 002.006;
--    kli = 3 classes (11.05, 13.01, 21.12) e 8 itens; sem_acesso_42501 = 2.
do $v$
declare
  r1 jsonb; r2 jsonb; n42501 int := 0;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'c4888699-704b-4827-9371-0f459b900404', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  r1 := public.nfse_recebida_detalhe('31062002220530541000139000000000080026126859995787');  -- NFS-e 800 Conexão (MovEstq 23301)
  r2 := public.nfe_recebida_detalhe('37a28943-047a-4270-ac98-e6701d321871');                -- NF-e 12072 Klinger (MovEstq 23257)
  perform set_config('request.jwt.claims', json_build_object('sub', 'b279c0cf-061c-4509-a95b-c7c3b172c300', 'role', 'authenticated')::text, true);
  begin perform public.nfse_recebida_detalhe('31062002220530541000139000000000080026126859995787');
  exception when insufficient_privilege then n42501 := n42501 + 1; end;
  begin perform public.nfe_recebida_detalhe('37a28943-047a-4270-ac98-e6701d321871');
  exception when insufficient_privilege then n42501 := n42501 + 1; end;
  perform set_config('role', 'none', true);
  raise exception 'VERIFICACAO %', jsonb_build_object(
    'k800_rateio', (select jsonb_agg(jsonb_build_object('classe', x->>'codigo_classe', 'cc', x->>'codigo_centro_ctrl',
                       'nome_cc', x->>'nome_centro_ctrl', 'pct', x->'percentual', 'valor', x->'valor'))
                    from jsonb_array_elements(r1->'movestq'->'rateio') x),
    'k800_itens', (select jsonb_agg(x->>'codigo_produto') from jsonb_array_elements(r1->'movestq'->'itens') x),
    'kli_classes', (select jsonb_agg(distinct x->>'codigo_classe') from jsonb_array_elements(r2->'movestq'->'rateio') x),
    'kli_itens', jsonb_array_length(r2->'movestq'->'itens'),
    'sem_acesso_42501', n42501);
end $v$;

-- 3) Cobertura: lançamentos de NFS-e/NF-e já com o detalhe (a tela mostra a classe) × ainda sem (a tela avisa).
select r.especie,
       count(*) filter (where r.detalhe_em is not null) as com_detalhe,
       count(*) filter (where r.detalhe_em is null)     as sem_detalhe
from public.rastreio_nf r
where r.codigo_empresa_filial = '1.01' and r.status = 'ok' and r.especie in ('NFS-e', 'NF-e')
group by r.especie;

-- 4) Classes e CCs gravados sem nome no cadastro do Hub (a tela mostra só o código). Em 17/12/2026: classe 21.16.
select 'classe' as tipo, x.codigo_classe as codigo, count(*) as linhas
from public.rastreio_nf_rateio x
where not exists (select 1 from public.classes_rec_desp c where c.codigo = x.codigo_classe)
group by x.codigo_classe
union all
select 'centro de custo', x.codigo_centro_ctrl, count(*)
from public.rastreio_nf_rateio x
where x.codigo_centro_ctrl is not null
  and not exists (select 1 from public.cost_centers c where c.erp_code = x.codigo_centro_ctrl)
group by x.codigo_centro_ctrl
order by 1, 3 desc;
