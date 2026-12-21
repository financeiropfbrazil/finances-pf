-- =====================================================================
-- NFSE-L2-B — Contexto de uma nota para os passos 2 a 6 (PLANO-NFSE, Fase L; plano aprovado pelo Pedro em 21/12/2026)
-- RPC nova, SÓ LEITURA: public.nfse_lancar_contexto(p_chave text) → jsonb (nulo se a chave não existe)
--   nota       — dados básicos, competência (dCompet) e situação no fisco e no Alvo (para avisar se foi lançada no meio)
--   retencao   — por imposto, do XML do ADN: ISS (só se tpRetISSQN = 2), IRRF (vRetIRRF), INSS (vRetCP),
--                PIS/COFINS/CSLL retidos juntos (vRetCSLL), total (vTotalRet), líquido (vLiq) e "confere" (soma = total)
--   pedidos    — do fornecedor (mesmos filtros de nfse_lancar_lista), com saldo, aprovação, mesmo valor/citado,
--                o sugerido (mesma regra da lista) e o rateio classe × CC com nomes (classes_rec_desp, cost_centers)
--   contratos  — a pagar ativos do fornecedor (CNPJ → compras_entidades_cache → contratos), com todas as parcelas
--                (livre ou com quais notas), a parcela sugerida (mesma regra da lista), as livres anteriores a ela e o
--                rateio de referência = o da última nota lançada no contrato (o item do contrato não traz classe)
--   e as horas de leitura dos espelhos de pedidos, lançamentos e contratos.
-- A regra de sugestão é a mesma de nfse_lancar_lista: mudar as duas juntas.
-- Gate: nfse_pode_acessar(). ACL: authenticated e service_role; nada para PUBLIC nem anon (revoke nominal de anon).
-- Testada em 21/12/2026 como SELECT puro em 8 notas (SPSP 1918, Waters 44234, Manuela 5, R&T 458, Zapsign 394979,
-- Localiza 1210160, Agreli 9, Socialmed 10). Rollback: NFSE-L2-B-contexto-rollback.sql.
-- =====================================================================
begin;
set local lock_timeout = '5s';

do $pre$
begin
  if (select count(*) from public.compras_pedidos) < 2500 then
    raise exception 'pré-voo: banco errado? (compras_pedidos < 2500)';
  end if;
  if to_regprocedure('public.nfse_lancar_contexto(text)') is not null then
    raise exception 'pré-voo: public.nfse_lancar_contexto(text) já existe — nada foi feito';
  end if;
  if to_regprocedure('public.nfse_pode_acessar()') is null or to_regprocedure('public._nfse_texto_pedido(text)') is null
     or to_regprocedure('public.nfse_lancar_lista(date)') is null then
    raise exception 'pré-voo: falta nfse_pode_acessar(), _nfse_texto_pedido(text) ou a NFSE-L2-A';
  end if;
  if to_regclass('public.classes_rec_desp') is null or to_regclass('public.cost_centers') is null then
    raise exception 'pré-voo: falta classes_rec_desp ou cost_centers';
  end if;
end $pre$;

create function public.nfse_lancar_contexto(p_chave text)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
-- NFSE-L2-B (PLANO-NFSE.md, Fase L). Só leitura.
begin
  if not public.nfse_pode_acessar() then
    raise exception 'Sem permissão para Notas de Serviço' using errcode = '42501';
  end if;

  return (
  with n as materialized (
    select v.chave_acesso, v.numero, v.prestador_nome, v.prestador_doc, v.data_emissao, v.valor_servico,
           v.valor_liquido, v.situacao_fisco, v.situacao_alvo
      from public.v_nfse_recebida v
     where v.chave_acesso = p_chave
     limit 1
  ), doc as materialized (
    -- XML da nota (o último do ADN com a P&F tomadora).
    select (select d.xml from public.nfse_adn_doc d
             where d.chave_acesso = p_chave and d.tipo_documento = 'NFSE' and d.papel_pf = 'tomador'
             order by d.nsu desc limit 1) as xml
  ), x as materialized (
    -- Retenções do XML do ADN. vRetCSLL traz PIS + COFINS + CSLL retidos juntos (4,65%); vPis/vCofins são só
    -- informativos (apuração), não retenção. ISS só é retido quando tpRetISSQN = 2.
    select substring(d.xml from '<(?:\w+:)?tpRetISSQN>([0-9])<') as tp_iss,
           substring(d.xml from '<(?:\w+:)?tpRetPisCofins>([0-9])<') as tp_pis_cofins,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vISSQN>([0-9.]+)<'), '')::numeric, 0) as v_iss,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vRetIRRF>([0-9.]+)<'), '')::numeric, 0) as v_irrf,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vRetCP>([0-9.]+)<'), '')::numeric, 0) as v_inss,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vRetCSLL>([0-9.]+)<'), '')::numeric, 0) as v_csrf,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vTotalRet>([0-9.]+)<'), '')::numeric, 0) as v_total,
           nullif(substring(d.xml from '<(?:\w+:)?vLiq>([0-9.]+)<'), '')::numeric as v_liq,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vPis>([0-9.]+)<'), '')::numeric, 0) as v_pis,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vCofins>([0-9.]+)<'), '')::numeric, 0) as v_cofins,
           substring(d.xml from '<(?:\w+:)?dCompet>([0-9-]+)<') as competencia,
           coalesce((select public._nfse_texto_pedido(d.xml)), '') as texto,
           d.xml is not null as tem_xml
      from doc d
  ), ent as materialized (
    select distinct on (e.codigo_entidade) e.codigo_entidade, regexp_replace(e.cnpj, '\D', '', 'g') as cnpj
      from public.compras_entidades_cache e where e.cnpj is not null
     order by e.codigo_entidade, e.updated_at desc
  ), ped as materialized (
    -- Pedidos do fornecedor: os mesmos filtros de nfse_lancar_lista / nfse_fila_lancamento (mudar juntas).
    select cp.numero, cp.aprovado, cp.status, cp.valor_total, cp.data_pedido, cp.classe_rateio, cp.classe_rec_desp,
           cp.centro_custo,
           cp.valor_total - coalesce((select sum(coalesce(l.valor_itens, l.valor_cabecalho, 0))
                                        from public.rastreio_nf_pedido l
                                       where l.pedido_numero = cp.numero and l.codigo_empresa_filial = '1.01'), 0) as saldo,
           coalesce(nullif(regexp_replace(coalesce(cp.cnpj_entidade, ''), '\D', '', 'g'), ''), e.cnpj) as cnpj
      from public.compras_pedidos cp
      left join ent e on e.codigo_entidade = cp.codigo_entidade
      cross join n
     where cp.codigo_empresa_filial = '1.01' and cp.numero not like 'RASCUNHO%'
       and coalesce(cp.status, '') not in ('Cancelado', 'Encerrado') and cp.status_local::text <> 'excluido_alvo'
       and coalesce(cp.codigo_ind_economico, '0000001') = '0000001'
       and cp.valor_total > 0
       and cp.data_pedido between n.data_emissao - 400 and n.data_emissao + 60
  ), pc as materialized (
    select p.*, p.cnpj = n.prestador_doc as mesmo_cnpj,
           abs(p.saldo - n.valor_servico) <= 0.01 as valor_igual,
           length(ltrim(p.numero, '0')) >= 4
             and x.texto ~ ('(?<![0-9])0*' || ltrim(p.numero, '0') || '(?![0-9])') as citado,
           p.saldo >= n.valor_servico - 0.01 as cobre
      from ped p cross join n cross join x
     where p.cnpj = n.prestador_doc
        or (length(n.prestador_doc) = 14 and length(p.cnpj) = 14 and left(p.cnpj, 8) = left(n.prestador_doc, 8))
  ), pc_sug as (
    -- Pedido sugerido: a mesma regra de nfse_lancar_lista (mesmo valor ou citado na nota, com saldo).
    select pc.numero from pc
     where pc.saldo > 0.01 and (pc.valor_igual or pc.citado)
     order by pc.valor_igual desc, pc.citado desc, (pc.aprovado = 'Total') desc, pc.data_pedido desc
     limit 1
  ), pc_lin as (
    -- Rateio do pedido em linhas classe × CC; o percentual é a parte do valor total (pelos valores das linhas).
    select pc.numero, l.ord, l.classe, l.cc, l.valor
      from pc
      cross join lateral (
        select row_number() over () as ord, cl.e->>'classe' as classe, cc.c->>'codigo' as cc,
               coalesce((cc.c->>'valor')::numeric, (cl.e->>'valor')::numeric) as valor
          from jsonb_array_elements(case when jsonb_typeof(pc.classe_rateio) = 'array' then pc.classe_rateio
                                         else '[]'::jsonb end) cl(e)
          cross join lateral jsonb_array_elements(
                 case when jsonb_typeof(cl.e->'centrosCusto') = 'array' and jsonb_array_length(cl.e->'centrosCusto') > 0
                      then cl.e->'centrosCusto'
                      else jsonb_build_array(jsonb_build_object('codigo', null, 'valor', cl.e->'valor')) end) cc(c)
        union all
        -- pedido sem rateio por classe: a classe e o CC do cabeçalho, 100%
        select 1, pc.classe_rec_desp, pc.centro_custo, pc.valor_total
         where not (jsonb_typeof(pc.classe_rateio) = 'array' and jsonb_array_length(pc.classe_rateio) > 0)
           and pc.classe_rec_desp is not null
      ) l
  ), pc_lin_t as (
    select l.*, sum(l.valor) over (partition by l.numero) as total from pc_lin l
  ), pc_rat as (
    select l.numero,
           jsonb_agg(jsonb_build_object(
             'classe', l.classe,
             'nome_classe', (select cl.nome from public.classes_rec_desp cl where cl.codigo = l.classe limit 1),
             'cc', l.cc,
             'nome_cc', (select ccu.name from public.cost_centers ccu where ccu.erp_code = l.cc limit 1),
             'valor', l.valor,
             'percentual', round(100 * l.valor / nullif(l.total, 0), 4))
             order by l.ord) as linhas
      from pc_lin_t l
     group by l.numero
  ), ctr as materialized (
    -- Contratos a pagar ativos do fornecedor (CNPJ da nota → entidade do Alvo → contrato).
    select c.id, c.numero_alvo, c.descricao, c.objeto, c.integracao, c.inicio_vigencia, c.fim_vigencia,
           c.valor_atual, cv.payload_alvo
      from n
      join ent e on e.cnpj = n.prestador_doc
      join public.contratos c on c.codigo_entidade = e.codigo_entidade and c.contrato_pag_rec = 'PAG'
                             and c.status = 'Ativo' and c.ausente_desde is null and c.situacao_hub = 'no_alvo'
      join public.contratos_versao cv on cv.contrato_id = c.id and cv.versao = c.versao
  ), parc as materialized (
    select c.numero_alvo,
           (pp->>'Sequencia')::int as sequencia,
           (pp->>'Valor')::numeric as valor,
           left(pp->>'DataVencimento', 10)::date as vencimento,
           left(pp->>'Competencia', 10)::date as competencia,
           (select coalesce(jsonb_agg(jsonb_build_object('numero', nf.numero, 'chave_movestq', nf.chave_movestq,
                                                         'lancada_em', nf.digitado_em) order by nf.digitado_em), '[]'::jsonb)
              from public.contratos_nf_item i
              join public.contratos_nf nf on nf.chave_movestq = i.chave_movestq
                                         and nf.codigo_empresa_filial = i.codigo_empresa_filial
             where i.numero_contrato = c.numero_alvo and i.sequencia_parcela = (pp->>'Sequencia')::int
               and nf.ausente_desde is null) as notas
      from ctr c
      cross join lateral jsonb_array_elements(coalesce(c.payload_alvo->'ParcPagContratoChildList', '[]'::jsonb)) pp
     where coalesce(pp->>'Tipo', 'Principal') = 'Principal'
  ), parc_sug as (
    -- Parcela sugerida: a mesma regra de nfse_lancar_lista (livre, mesmo valor, vencimento mais perto da emissão).
    select distinct on (p.numero_alvo) p.numero_alvo, p.sequencia, p.vencimento
      from parc p cross join n
     where jsonb_array_length(p.notas) = 0 and abs(p.valor - n.valor_servico) <= 0.01
     order by p.numero_alvo, abs(p.vencimento - n.data_emissao), p.sequencia
  ), ref as (
    -- Rateio de referência do contrato: o da última nota lançada nele (o item do contrato não traz classe).
    select distinct on (i.numero_contrato) i.numero_contrato, nf.numero, nf.chave_movestq, nf.digitado_em, nf.rateio
      from public.contratos_nf_item i
      join public.contratos_nf nf on nf.chave_movestq = i.chave_movestq and nf.codigo_empresa_filial = i.codigo_empresa_filial
     where i.numero_contrato in (select c.numero_alvo from ctr c)
       and nf.ausente_desde is null and jsonb_typeof(nf.rateio) = 'array' and jsonb_array_length(nf.rateio) > 0
     order by i.numero_contrato, nf.digitado_em desc
  ), ref_exp as (
    select r.numero_contrato, l.ord, l.e->>'classe' as classe, l.e->>'cc' as cc, (l.e->>'valor')::numeric as valor
      from ref r
      cross join lateral jsonb_array_elements(r.rateio) with ordinality l(e, ord)
  ), ref_t as (
    select e.*, sum(e.valor) over (partition by e.numero_contrato) as total from ref_exp e
  ), ref_lin as (
    select t.numero_contrato,
           jsonb_agg(jsonb_build_object(
             'classe', t.classe,
             'nome_classe', (select cl.nome from public.classes_rec_desp cl where cl.codigo = t.classe limit 1),
             'cc', t.cc,
             'nome_cc', (select ccu.name from public.cost_centers ccu where ccu.erp_code = t.cc limit 1),
             'valor', t.valor,
             'percentual', round(100 * t.valor / nullif(t.total, 0), 4))
             order by t.ord) as linhas
      from ref_t t
     group by t.numero_contrato
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'nota', jsonb_build_object(
      'chave_acesso', n.chave_acesso, 'numero', n.numero, 'prestador_nome', n.prestador_nome,
      'prestador_doc', n.prestador_doc, 'data_emissao', n.data_emissao, 'competencia', x.competencia,
      'valor_servico', n.valor_servico, 'valor_liquido', n.valor_liquido,
      'situacao_fisco', n.situacao_fisco, 'situacao_alvo', n.situacao_alvo),
    'retencao', jsonb_build_object(
      'tem_xml', x.tem_xml,
      'iss_retido', x.tp_iss = '2',
      'iss', case when x.tp_iss = '2' then x.v_iss else 0 end,
      'irrf', x.v_irrf, 'inss', x.v_inss, 'pis_cofins_csll', x.v_csrf,
      'total', x.v_total,
      'valor_liquido', x.v_liq,
      -- a soma dos impostos retidos bate com o total do XML?
      'confere', abs((case when x.tp_iss = '2' then x.v_iss else 0 end) + x.v_irrf + x.v_inss + x.v_csrf - x.v_total) <= 0.01,
      'tp_ret_iss', x.tp_iss, 'tp_ret_pis_cofins', x.tp_pis_cofins,
      'pis_informado', x.v_pis, 'cofins_informado', x.v_cofins),
    'pedidos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', pc.numero, 'aprovado', pc.aprovado, 'status', pc.status, 'data_pedido', pc.data_pedido,
               'valor_total', pc.valor_total, 'saldo', round(pc.saldo, 2), 'mesmo_cnpj', pc.mesmo_cnpj,
               'valor_igual', pc.valor_igual, 'citado_na_nota', pc.citado, 'cobre_valor', pc.cobre,
               'sugerido', coalesce(pc.numero = (select s.numero from pc_sug s), false),
               'rateio', coalesce(r.linhas, '[]'::jsonb))
             order by (pc.numero = (select s.numero from pc_sug s)) desc nulls last, (pc.saldo > 0.01) desc,
                      pc.valor_igual desc, pc.citado desc, (pc.aprovado = 'Total') desc, pc.data_pedido desc)
        from pc left join pc_rat r on r.numero = pc.numero), '[]'::jsonb),
    'contratos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'numero', c.numero_alvo, 'descricao', c.descricao, 'objeto', c.objeto, 'integracao', c.integracao,
               'inicio_vigencia', c.inicio_vigencia, 'fim_vigencia', c.fim_vigencia, 'valor_atual', c.valor_atual,
               'parcela_sugerida', s.sequencia,
               'livres_anteriores', (select count(*) from parc p
                                      where p.numero_alvo = c.numero_alvo and jsonb_array_length(p.notas) = 0
                                        and p.vencimento < s.vencimento),
               'parcelas', (select coalesce(jsonb_agg(jsonb_build_object(
                                     'sequencia', p.sequencia, 'valor', p.valor, 'vencimento', p.vencimento,
                                     'competencia', p.competencia, 'livre', jsonb_array_length(p.notas) = 0,
                                     'notas', p.notas) order by p.sequencia), '[]'::jsonb)
                              from parc p where p.numero_alvo = c.numero_alvo),
               'rateio_referencia', case when rf.numero_contrato is null then null else jsonb_build_object(
                                      'nota', rf.numero, 'chave_movestq', rf.chave_movestq, 'lancada_em', rf.digitado_em,
                                      'linhas', coalesce(rl.linhas, '[]'::jsonb)) end)
             order by (s.sequencia is not null) desc, c.numero_alvo)
        from ctr c
        left join parc_sug s on s.numero_alvo = c.numero_alvo
        left join ref rf on rf.numero_contrato = c.numero_alvo
        left join ref_lin rl on rl.numero_contrato = c.numero_alvo), '[]'::jsonb),
    -- Horas de leitura dos espelhos de que a tela depende.
    'pedidos_lidos_em', (select max(cp.synced_at) from public.compras_pedidos cp),
    'lancamentos_lidos_em', (select max(rn.carregado_em) from public.rastreio_nf rn where rn.codigo_empresa_filial = '1.01'),
    'contratos_lidos_em', (select max(c2.ultima_leitura_detalhe_em) from public.contratos c2))
  from n cross join x
  );
end;
$function$;

comment on function public.nfse_lancar_contexto(text) is
  'NFSE-L2-B: contexto de uma NFS-e para lançar (Fase L) — retenções por imposto do XML, pedidos com rateio, contratos com parcelas e rateio de referência. Só leitura. Gate nfse_pode_acessar(). Mesma regra de sugestão de nfse_lancar_lista.';

revoke all on function public.nfse_lancar_contexto(text) from public;
revoke execute on function public.nfse_lancar_contexto(text) from anon;
grant execute on function public.nfse_lancar_contexto(text) to authenticated, service_role;

do $pos$
begin
  if has_function_privilege('anon', 'public.nfse_lancar_contexto(text)', 'execute') then
    raise exception 'conferência: anon com EXECUTE';
  end if;
  if not has_function_privilege('authenticated', 'public.nfse_lancar_contexto(text)', 'execute') then
    raise exception 'conferência: authenticated sem EXECUTE';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.nfse_lancar_contexto(text)'::regprocedure) then
    raise exception 'conferência: sem SECURITY DEFINER';
  end if;
end $pos$;

commit;
