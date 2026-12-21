-- =====================================================================
-- NFSE-L8-A — DL-7 no banco (PLANO-NFSE, Fase L; tarefa aprovada pelo Pedro em 21/12/2026)
-- Lançar sem PDF da nota e sem boleto no Hub. Duas funções trocadas no lugar (create or replace: as permissões ficam):
--   1. public.nfse_fila_lancamento() — fila do Klaus (Edge entregar-boleto-nfse, service role). Entram também as notas
--      SEM boleto no Hub emitidas nos últimos 90 dias (as com boleto, como antes, sem corte de data). Campos novos por
--      nota: sem_boleto e pdf_nota_no_hub. O resto da resposta não muda (a Edge e o buscar_boleto.py só repassam).
--   2. public.nfse_lancar_lista(date) — lista da tela "Lançar NFS-e" (L2-A). Sai a situação falta_anexo: sem trava e
--      com vínculo definido, a nota fica "pronta". A contagem de anexos continua em 'anexos'.
-- Testado em 21/12/2026 como função temporária (pg_temp), sem gravar: fila = 26 notas (1 com boleto, a SPSP 1918;
-- 25 sem boleto, desde 28/09), ~5 s; lista = as mesmas 98 notas, só 5 "falta_anexo" → "pronta", nada mais muda.
-- Rollback: NFSE-L8-A-rollback.sql. Conferência: NFSE-L8-A-verificar.sql.
-- =====================================================================
begin;
set local lock_timeout = '5s';

do $pre$
begin
  if (select count(*) from public.compras_pedidos) < 2500 then
    raise exception 'pré-voo: banco errado? (compras_pedidos < 2500)';
  end if;
  if to_regprocedure('public.nfse_fila_lancamento()') is null or to_regprocedure('public.nfse_lancar_lista(date)') is null then
    raise exception 'pré-voo: falta nfse_fila_lancamento() ou nfse_lancar_lista(date)';
  end if;
  -- versões de 21/12 (NFSE-1.21 e NFSE-L2-A): só troca se o corpo de agora for o conhecido (ninguém mexeu desde a preparação).
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.nfse_fila_lancamento()'::regprocedure) <> '3fdc2c869427490c2251ae283460caea' then
    raise exception 'pré-voo: nfse_fila_lancamento() não é a versão esperada — nada foi feito';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.nfse_lancar_lista(date)'::regprocedure) <> 'b35e2003a6a807850b827e4b6df3416b' then
    raise exception 'pré-voo: nfse_lancar_lista(date) não é a versão esperada — nada foi feito';
  end if;
end $pre$;

CREATE OR REPLACE FUNCTION public.nfse_fila_lancamento()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
-- NFSE-1.21 (PLANO-NFSE.md). Só a Edge entregar-boleto-nfse chama (service role). Só leitura.
-- NFSE-L8-A (DL-7, 21/12/2026): o boleto deixou de ser obrigatório. Entram também as notas SEM boleto no Hub emitidas
-- nos últimos 90 dias (o mesmo corte da tela "Lançar NFS-e"); as com boleto entram como antes, sem corte de data.
-- Cada nota diz se tem boleto (sem_boleto) e se tem o PDF da nota no Hub (pdf_nota_no_hub). Sem boleto, o lançamento
-- só segue com justificativa; sem PDF da nota, vai o DANFSe gerado do XML.
declare
  r       record;
  v_xml   text;
  x       xml;
  v_txt   text;
  v_ped   jsonb;
  v_sug   jsonb;
  v_notas jsonb := '[]'::jsonb;
begin
  for r in
    with b as (
      select a.chave_acesso, min(a.enviado_em) as anexado_em, count(*) as qtd
        from public.nfse_anexo a
       where a.tipo = 'boleto' and a.removido_em is null and a.substituido_em is null
       group by a.chave_acesso
    ), nf as (
      select a.chave_acesso, count(*) as qtd
        from public.nfse_anexo a
       where a.tipo = 'nf' and a.removido_em is null and a.substituido_em is null
       group by a.chave_acesso
    )
    select v.chave_acesso, v.numero, v.prestador_nome, v.prestador_doc, v.data_emissao, v.valor_servico,
           v.valor_liquido, v.dias_desde_emissao, v.situacao_fisco, b.anexado_em, coalesce(b.qtd, 0) as qtd,
           coalesce(nf.qtd, 0) as nf_qtd
      from public.v_nfse_recebida v
      left join b on b.chave_acesso = v.chave_acesso
      left join nf on nf.chave_acesso = v.chave_acesso
     where v.situacao_alvo = 'nao_lancada' and v.cancelada_em is null
       and (b.chave_acesso is not null
            or v.data_emissao >= (now() at time zone 'America/Sao_Paulo')::date - 90)
     order by v.data_emissao, v.prestador_nome, v.numero
  loop
    -- Texto da nota (descrição + informações complementares), para ver se cita o número do pedido.
    v_txt := '';
    select d.xml into v_xml from public.nfse_adn_doc d
     where d.chave_acesso = r.chave_acesso and d.tipo_documento = 'NFSE' and d.papel_pf = 'tomador'
     order by d.nsu desc limit 1;
    begin
      x := xmlparse(document ltrim(v_xml, chr(65279)));
      v_txt := coalesce(public.nfse_adn_xp(x, 'cServ/xDescServ'), '') || ' ' || coalesce(public.nfse_adn_xp(x, 'xInfComp'), '');
    exception when others then
      v_txt := '';
    end;

    -- Pedidos candidatos: os mesmos critérios da sugestão do detalhe (nfse_recebida_detalhe), sem o filtro de ±20%.
    with ent as (
      select distinct on (e.codigo_entidade) e.codigo_entidade, regexp_replace(e.cnpj, '\D', '', 'g') as cnpj
        from public.compras_entidades_cache e where e.cnpj is not null
       order by e.codigo_entidade, e.updated_at desc
    ), ped as (
      select cp.numero, cp.aprovado, cp.status, cp.status_aprovacao, cp.valor_total, cp.data_pedido,
             coalesce(nullif(regexp_replace(coalesce(cp.cnpj_entidade, ''), '\D', '', 'g'), ''), e.cnpj) as cnpj
        from public.compras_pedidos cp
        left join ent e on e.codigo_entidade = cp.codigo_entidade
       where cp.codigo_empresa_filial = '1.01' and cp.numero not like 'RASCUNHO%'
         and coalesce(cp.status, '') not in ('Cancelado', 'Encerrado') and cp.status_local::text <> 'excluido_alvo'
         and coalesce(cp.codigo_ind_economico, '0000001') = '0000001'
         and cp.data_pedido between r.data_emissao - 400 and r.data_emissao + 60
         and cp.valor_total > 0
    ), c as (
      select p.*,
             p.valor_total - coalesce((select sum(coalesce(l.valor_itens, l.valor_cabecalho, 0))
                                         from public.rastreio_nf_pedido l
                                        where l.pedido_numero = p.numero and l.codigo_empresa_filial = '1.01'), 0) as saldo,
             length(ltrim(p.numero, '0')) >= 4
               and v_txt ~ ('(?<![0-9])0*' || ltrim(p.numero, '0') || '(?![0-9])') as citado
        from ped p
       where p.cnpj = r.prestador_doc
          or (length(r.prestador_doc) = 14 and length(p.cnpj) = 14 and left(p.cnpj, 8) = left(r.prestador_doc, 8))
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'numero', c.numero, 'aprovado', c.aprovado, 'status', c.status, 'status_aprovacao', c.status_aprovacao,
             'valor_total', c.valor_total, 'saldo', round(c.saldo, 2), 'data_pedido', c.data_pedido,
             'mesmo_cnpj', c.cnpj = r.prestador_doc, 'citado_na_nota', c.citado,
             'cobre_valor', c.saldo >= r.valor_servico - 0.01, 'valor_igual', abs(c.saldo - r.valor_servico) <= 0.01)
           order by abs(c.saldo - r.valor_servico) <= 0.01 desc, c.citado desc, (c.aprovado = 'Total') desc,
                    c.saldo >= r.valor_servico - 0.01 desc, c.data_pedido desc), '[]'::jsonb)
      into v_ped
      from c
     where c.saldo > 0.01;

    -- Pedido sugerido: o de MESMO VALOR (saldo = valor da nota) ou o CITADO no texto da nota, nessa ordem. Outro
    -- pedido aberto do fornecedor não serve de sugestão (fornecedor recorrente tem vários): aí é "pedido_a_definir".
    select e.p into v_sug
      from jsonb_array_elements(v_ped) with ordinality as e(p, ordem)
     where (e.p->>'valor_igual')::boolean or (e.p->>'citado_na_nota')::boolean
     order by e.ordem limit 1;

    v_notas := v_notas || jsonb_build_array(jsonb_build_object(
      'chave_acesso', r.chave_acesso, 'numero', r.numero, 'prestador_nome', r.prestador_nome,
      'prestador_doc', r.prestador_doc, 'data_emissao', r.data_emissao, 'valor_servico', r.valor_servico,
      'valor_liquido', r.valor_liquido, 'dias_desde_emissao', r.dias_desde_emissao, 'situacao_fisco', r.situacao_fisco,
      'boleto', jsonb_build_object('anexado_em', r.anexado_em, 'qtd', r.qtd),
      'sem_boleto', r.qtd = 0,
      'pdf_nota_no_hub', r.nf_qtd > 0,
      'pedidos', v_ped,
      'pedido_sugerido', v_sug->>'numero',
      'situacao', case
        when jsonb_array_length(v_ped) = 0 then 'sem_pedido'
        when v_sug is null then 'pedido_a_definir'
        when v_sug->>'aprovado' = 'Total' and (v_sug->>'cobre_valor')::boolean then 'pronta'
        else 'pedido_nao_aprovado'
      end));
  end loop;

  return jsonb_build_object(
    'gerado_em', now(),
    -- "não lançada" é o que o Hub sabia na última leitura do Alvo: o Klaus confere no Alvo antes de lançar.
    'lancamentos_lidos_em', (select max(rn.carregado_em) from public.rastreio_nf rn where rn.codigo_empresa_filial = '1.01'),
    'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'notas', v_notas);
end;
$function$;

comment on function public.nfse_fila_lancamento() is
  'NFSE-1.21 + NFSE-L8-A (PLANO-NFSE.md, DL-7): NFS-e não lançadas no Alvo e não canceladas — com boleto anexado (como antes) ou, sem boleto, emitidas nos últimos 90 dias —, cada uma com sem_boleto, pdf_nota_no_hub, os pedidos candidatos e a aprovação de cada um. Só para a Edge entregar-boleto-nfse (acao = fila), service role. Só leitura.';

create or replace function public.nfse_lancar_lista(p_desde date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
-- NFSE-L2-A (PLANO-NFSE.md, Fase L). Só leitura.
begin
  if not public.nfse_pode_acessar() then
    raise exception 'Sem permissão para Notas de Serviço' using errcode = '42501';
  end if;

  return (
  with base as materialized (
    select v.chave_acesso, v.numero, v.prestador_nome, v.prestador_doc, v.data_emissao, v.valor_servico,
           v.valor_liquido, v.dias_desde_emissao
      from public.v_nfse_recebida v
     where v.situacao_alvo = 'nao_lancada' and v.situacao_fisco = 'normal' and v.cancelada_em is null
       and (p_desde is null or v.data_emissao >= p_desde)
  ), doc as materialized (
    -- XML da nota (o último do ADN com a P&F tomadora): retenção e texto que pode citar o pedido.
    select b.chave_acesso, x.xml
      from base b
      left join lateral (select d.xml from public.nfse_adn_doc d
                          where d.chave_acesso = b.chave_acesso and d.tipo_documento = 'NFSE' and d.papel_pf = 'tomador'
                          order by d.nsu desc limit 1) x on true
  ), ret as materialized (
    select d.chave_acesso,
           coalesce(nullif(substring(d.xml from '<(?:\w+:)?vTotalRet>([0-9.]+)<'), '')::numeric, 0) as total,
           substring(d.xml from '<(?:\w+:)?tpRetISSQN>([0-9])<') = '2' as iss_retido,
           coalesce((select public._nfse_texto_pedido(d.xml)), '') as texto
      from doc d
  ), anx as materialized (
    select a.chave_acesso,
           count(*) filter (where a.tipo = 'nf') as nf,
           count(*) filter (where a.tipo = 'boleto') as boleto
      from public.nfse_anexo a
     where a.removido_em is null and a.substituido_em is null
       and a.chave_acesso in (select b.chave_acesso from base b)
     group by a.chave_acesso
  ), ent as materialized (
    select distinct on (e.codigo_entidade) e.codigo_entidade, regexp_replace(e.cnpj, '\D', '', 'g') as cnpj
      from public.compras_entidades_cache e where e.cnpj is not null
     order by e.codigo_entidade, e.updated_at desc
  ), fat as materialized (
    select l.pedido_numero, sum(coalesce(l.valor_itens, l.valor_cabecalho, 0)) as ja_faturado
      from public.rastreio_nf_pedido l
     where l.codigo_empresa_filial = '1.01'
     group by l.pedido_numero
  ), ped as materialized (
    -- Pedidos do fornecedor: os mesmos filtros de nfse_fila_lancamento / nfse_pedidos_sugeridos.
    select cp.numero, cp.aprovado, cp.status, cp.valor_total, cp.data_pedido,
           cp.valor_total - coalesce(f.ja_faturado, 0) as saldo,
           coalesce(nullif(regexp_replace(coalesce(cp.cnpj_entidade, ''), '\D', '', 'g'), ''), e.cnpj) as cnpj
      from public.compras_pedidos cp
      left join ent e on e.codigo_entidade = cp.codigo_entidade
      left join fat f on f.pedido_numero = cp.numero
     where cp.codigo_empresa_filial = '1.01' and cp.numero not like 'RASCUNHO%'
       and coalesce(cp.status, '') not in ('Cancelado', 'Encerrado') and cp.status_local::text <> 'excluido_alvo'
       and coalesce(cp.codigo_ind_economico, '0000001') = '0000001'
       and cp.valor_total > 0
  ), pc as materialized (
    select b.chave_acesso, p.numero, p.aprovado, p.saldo,
           abs(p.saldo - b.valor_servico) <= 0.01 as valor_igual,
           length(ltrim(p.numero, '0')) >= 4
             and r.texto ~ ('(?<![0-9])0*' || ltrim(p.numero, '0') || '(?![0-9])') as citado,
           p.saldo >= b.valor_servico - 0.01 as cobre,
           p.data_pedido
      from base b
      join ret r on r.chave_acesso = b.chave_acesso
      join ped p on p.data_pedido between b.data_emissao - 400 and b.data_emissao + 60
                and (p.cnpj = b.prestador_doc
                     or (length(b.prestador_doc) = 14 and length(p.cnpj) = 14 and left(p.cnpj, 8) = left(b.prestador_doc, 8)))
  ), pc_sug as (
    -- Pedido sugerido: o de MESMO VALOR (saldo = valor da nota) ou o CITADO no texto da nota (regra da NFSE-1.21).
    select distinct on (pc.chave_acesso) pc.*
      from pc
     where pc.saldo > 0.01 and (pc.valor_igual or pc.citado)
     order by pc.chave_acesso, pc.valor_igual desc, pc.citado desc, (pc.aprovado = 'Total') desc, pc.data_pedido desc
  ), pc_res as (
    select pc.chave_acesso,
           count(*) filter (where pc.saldo > 0.01) as abertos,
           coalesce(jsonb_agg(pc.numero order by pc.numero) filter (where pc.saldo <= 0.01 and pc.aprovado = 'Total'),
                    '[]'::jsonb) as sem_saldo
      from pc group by pc.chave_acesso
  ), ctr as materialized (
    -- Contratos a pagar ativos do fornecedor (CNPJ da nota → entidade do Alvo → contrato) e as parcelas.
    select b.chave_acesso, c.numero_alvo,
           (pp->>'Sequencia')::int as sequencia,
           (pp->>'Valor')::numeric as valor,
           left(pp->>'DataVencimento', 10)::date as vencimento,
           left(pp->>'Competencia', 10)::date as competencia,
           not exists (select 1 from public.contratos_nf_item i
                         join public.contratos_nf n on n.chave_movestq = i.chave_movestq
                                                   and n.codigo_empresa_filial = i.codigo_empresa_filial
                        where i.numero_contrato = c.numero_alvo and i.sequencia_parcela = (pp->>'Sequencia')::int
                          and n.ausente_desde is null) as livre
      from base b
      join ent e on e.cnpj = b.prestador_doc
      join public.contratos c on c.codigo_entidade = e.codigo_entidade and c.contrato_pag_rec = 'PAG'
                             and c.status = 'Ativo' and c.ausente_desde is null and c.situacao_hub = 'no_alvo'
      join public.contratos_versao cv on cv.contrato_id = c.id and cv.versao = c.versao
      cross join lateral jsonb_array_elements(coalesce(cv.payload_alvo->'ParcPagContratoChildList', '[]'::jsonb)) pp
     where coalesce(pp->>'Tipo', 'Principal') = 'Principal'
  ), ctr_sug as (
    -- Parcela sugerida: livre e com o valor da nota; entre elas, a de vencimento mais perto da emissão.
    select distinct on (t.chave_acesso) t.*, b.valor_servico
      from ctr t join base b on b.chave_acesso = t.chave_acesso
     where t.livre and abs(t.valor - b.valor_servico) <= 0.01
     order by t.chave_acesso, abs(t.vencimento - b.data_emissao), t.sequencia
  ), ctr_res as (
    select t.chave_acesso, count(distinct t.numero_alvo) as contratos,
           count(*) filter (where t.livre) as parcelas_livres,
           count(*) filter (where t.livre and abs(t.valor - b.valor_servico) <= 0.01) as livres_mesmo_valor
      from ctr t join base b on b.chave_acesso = t.chave_acesso
     group by t.chave_acesso
  ), nota as (
    select b.*, r.total as ret_total, r.iss_retido,
           coalesce(a.nf, 0) as anx_nf, coalesce(a.boleto, 0) as anx_boleto,
           ps.numero as ped_num, ps.aprovado as ped_aprovado, ps.saldo as ped_saldo, ps.valor_igual as ped_valor_igual,
           ps.citado as ped_citado, ps.cobre as ped_cobre,
           coalesce(pr.abertos, 0) as ped_abertos, coalesce(pr.sem_saldo, '[]'::jsonb) as ped_sem_saldo,
           cs.numero_alvo as ctr_num, cs.sequencia as ctr_seq, cs.valor as ctr_valor, cs.vencimento as ctr_venc,
           cs.competencia as ctr_comp,
           coalesce(cr.contratos, 0) as ctr_qtd, coalesce(cr.parcelas_livres, 0) as ctr_livres,
           coalesce(cr.livres_mesmo_valor, 0) as ctr_livres_mesmo_valor,
           -- parcelas livres do mesmo contrato que vencem antes da sugerida: a tela avisa para conferir qual a nota paga
           (select count(*) from ctr t
             where t.chave_acesso = b.chave_acesso and t.numero_alvo = cs.numero_alvo and t.livre
               and t.vencimento < cs.vencimento) as ctr_livres_anteriores
      from base b
      left join ret r on r.chave_acesso = b.chave_acesso
      left join anx a on a.chave_acesso = b.chave_acesso
      left join pc_sug ps on ps.chave_acesso = b.chave_acesso
      left join pc_res pr on pr.chave_acesso = b.chave_acesso
      left join ctr_sug cs on cs.chave_acesso = b.chave_acesso
      left join ctr_res cr on cr.chave_acesso = b.chave_acesso
  ), cls as (
    select n.*,
           case when n.ped_num is not null then 'pedido'
                when n.ctr_num is not null then 'contrato'
                when n.ctr_livres > 0 or n.ped_abertos > 0 then 'a_definir'
                else 'nenhum' end as vinculo,
           case when n.ped_num is not null and coalesce(n.ped_aprovado, '') <> 'Total' then 'pedido_nao_aprovado'
                when n.ped_num is not null and not n.ped_cobre then 'saldo_insuficiente'
                when n.ped_num is null and n.ctr_num is null and n.ctr_livres = 0 and n.ped_abertos = 0
                     and jsonb_array_length(n.ped_sem_saldo) > 0 then 'pedido_sem_saldo'
                when n.ped_num is null and n.ctr_num is null and n.ctr_livres = 0 and n.ped_abertos = 0
                     then 'sem_pedido_nem_contrato'
           end as trava
      from nota n
  )
  select jsonb_build_object(
    'gerado_em', now(),
    'desde', p_desde,
    -- "Não lançada" é o que o Hub sabia na última leitura de cada espelho: a tela mostra estas horas.
    'adn_lido_em', (select max(d.lido_em) from public.nfse_adn_doc d),
    'lancamentos_lidos_em', (select max(rn.carregado_em) from public.rastreio_nf rn where rn.codigo_empresa_filial = '1.01'),
    'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f),
    'contratos_lidos_em', (select max(c.ultima_leitura_detalhe_em) from public.contratos c),
    'notas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'chave_acesso', c.chave_acesso, 'numero', c.numero, 'prestador_nome', c.prestador_nome,
        'prestador_doc', c.prestador_doc, 'data_emissao', c.data_emissao, 'valor_servico', c.valor_servico,
        'valor_liquido', c.valor_liquido, 'dias_desde_emissao', c.dias_desde_emissao,
        'retencao', jsonb_build_object('total', c.ret_total, 'iss_retido', coalesce(c.iss_retido, false)),
        'anexos', jsonb_build_object('nf', c.anx_nf, 'boleto', c.anx_boleto),
        'pedido', jsonb_build_object(
           'sugerido', case when c.ped_num is null then null else jsonb_build_object(
              'numero', c.ped_num, 'aprovado', c.ped_aprovado, 'saldo', round(c.ped_saldo, 2),
              'valor_igual', c.ped_valor_igual, 'citado_na_nota', c.ped_citado, 'cobre_valor', c.ped_cobre) end,
           'abertos', c.ped_abertos, 'sem_saldo', c.ped_sem_saldo),
        'contrato', jsonb_build_object(
           'sugerido', case when c.ctr_num is null then null else jsonb_build_object(
              'numero', c.ctr_num, 'parcela', c.ctr_seq, 'valor', c.ctr_valor, 'vencimento', c.ctr_venc,
              'competencia', c.ctr_comp) end,
           'contratos', c.ctr_qtd, 'parcelas_livres', c.ctr_livres, 'livres_mesmo_valor', c.ctr_livres_mesmo_valor,
           'livres_anteriores', coalesce(c.ctr_livres_anteriores, 0)),
        'vinculo', c.vinculo,
        'trava', c.trava,
        -- NFSE-L8-A (DL-7, 21/12/2026): faltar o PDF da nota ou o boleto no Hub não é mais situação; a contagem
        -- continua em 'anexos' (sem PDF vai o DANFSe gerado do XML; sem boleto, só com justificativa).
        'situacao', case when c.trava is not null then 'trava'
                         when c.vinculo = 'a_definir' then 'a_definir'
                         else 'pronta' end)
        order by c.data_emissao, c.prestador_nome, c.numero)
      from cls c), '[]'::jsonb))
  );
end;
$function$;

comment on function public.nfse_lancar_lista(date) is
  'NFSE-L2-A + NFSE-L8-A (DL-7): lista para lançar NFS-e (Fase L) — não lançadas e normais no fisco desde p_desde, com retenção, anexos, pedido/contrato sugerido, trava e situação (trava, a_definir ou pronta; faltar anexo não é mais situação). Só leitura. Gate nfse_pode_acessar().';

do $pos$
begin
  if has_function_privilege('anon', 'public.nfse_fila_lancamento()', 'execute')
     or has_function_privilege('authenticated', 'public.nfse_fila_lancamento()', 'execute') then
    raise exception 'conferência: nfse_fila_lancamento() com EXECUTE para anon ou authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.nfse_fila_lancamento()', 'execute') then
    raise exception 'conferência: nfse_fila_lancamento() sem EXECUTE para service_role';
  end if;
  if has_function_privilege('anon', 'public.nfse_lancar_lista(date)', 'execute') then
    raise exception 'conferência: nfse_lancar_lista(date) com EXECUTE para anon';
  end if;
  if not has_function_privilege('authenticated', 'public.nfse_lancar_lista(date)', 'execute') then
    raise exception 'conferência: nfse_lancar_lista(date) sem EXECUTE para authenticated';
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = 'public.nfse_lancar_lista(date)'::regprocedure) then
    raise exception 'conferência: nfse_lancar_lista sem SECURITY DEFINER';
  end if;
  if (select md5(p.prosrc) from pg_proc p where p.oid = 'public.nfse_fila_lancamento()'::regprocedure) <> '34cc18fb334700286591acd828b77400'
     or (select md5(p.prosrc) from pg_proc p where p.oid = 'public.nfse_lancar_lista(date)'::regprocedure) <> '87f856fd6216bb1e8c0a5d1c1c81162c' then
    raise exception 'conferência: o corpo gravado não é o esperado';
  end if;
end $pos$;

commit;
