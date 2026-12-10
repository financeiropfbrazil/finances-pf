-- =====================================================================
-- CT-9a — Contratos: execução das parcelas (banco, só leitura do Alvo)
-- PLANO-CONTRATOS.md §4.5. Projeto: hbtggrbauguukewiknew (Financial Hub).
-- Rollback: sql/CT-9a-execucao-rollback.sql · Conferência: sql/CT-9a-execucao-verificar.sql
--
-- Para cada parcela de contrato, mostrar o que de fato aconteceu: a NF que a pagou, o
-- título real, se foi paga e quando, e o centro de custo realizado.
--
-- Caminho (provado no contrato 032 em 10/12/2026):
--   parcela → projeção (DocFin CT, Projecao = Sim)          — já no Hub (contratos_versao)
--   NF tipo E0000238 "ENTRADA POR CONTRATO" → ITEM com NumeroContrato / SequenciaParcPagContrato
--                                                            — NOVO: lido por MovEstq/Load (CT-9b)
--   NF → título real (Projecao = Não) pela ChaveMovEstq → pagamento
--                                                            — já no Hub (fin_parcelas_pagar)
--
-- O que cria:
--   1. contratos_nf       — uma linha por NF do tipo lida no Alvo (cabeçalho, rateio, parcelas da NF);
--   2. contratos_nf_item  — itens dessas NFs ligados a contrato (contrato, item, parcela informada);
--   3. RPCs da Edge (só service_role): contratos_nf_fila, contratos_nf_gravar, contratos_nf_registrar_falha;
--   4. RPC da tela: contrato_execucao(uuid) — SECURITY DEFINER, gate admin ou contratos.access.
-- O que NÃO faz: nada no Alvo, nada em tabelas existentes, nenhuma policy de escrita, nada para anon,
-- nenhuma mudança na contrato_detalhe (CT-5) nem na Edge (isso é o CT-9b).
-- =====================================================================

do $$
begin
  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace
              and relname in ('contratos_nf', 'contratos_nf_item')) then
    raise exception 'CT-9a: tabelas já existem — o script não foi feito para reaplicar';
  end if;
  if not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'contrato_detalhe') then
    raise exception 'CT-9a: contrato_detalhe não existe (CT-5 não aplicado)';
  end if;
  if not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname = 'rastreio_nf') then
    raise exception 'CT-9a: public.rastreio_nf não existe';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------
create table public.contratos_nf (
  codigo_empresa_filial text        not null default '1.01',
  chave_movestq         bigint      not null,
  numero                text,
  especie               text,
  serie                 text,
  codigo_entidade       text,
  codigo_tipo_lanc      text,
  data_movimento        date,
  data_emissao          date,
  valor_documento       numeric(18,2),
  lancado_por           text,                       -- CodigoUsuario da NF
  digitado_em           timestamptz,                -- DataHoraDigitacao
  rateio                jsonb       not null default '[]'::jsonb,  -- [{classe, cc, valor, percentual}] (realizado)
  parcelas_nf           jsonb       not null default '[]'::jsonb,  -- [{sequencia, duplicata, vencimento, valor}]
  payload_hash          text,
  payload_alvo          jsonb,
  situacao              text        not null default 'lida'
                        check (situacao in ('lida', 'erro', 'estacionada', 'nao_encontrada')),
  tentativas            integer     not null default 0,
  proxima_em            timestamptz,
  ultimo_erro           text,
  primeira_leitura_em   timestamptz not null default now(),
  lida_em               timestamptz,
  ausente_desde         timestamptz,                -- MovEstq/Load 200 com corpo nulo = excluída no Alvo
  primary key (codigo_empresa_filial, chave_movestq)
);
comment on table public.contratos_nf is
  'CT-9: NFs de entrada do tipo integrado a contrato (E0000238), lidas por MovEstq/Load. Só leitura do Alvo.';

create table public.contratos_nf_item (
  codigo_empresa_filial  text    not null,
  chave_movestq          bigint  not null,
  sequencia              integer not null,          -- Sequencia do item na NF
  numero_contrato        text    not null,
  sequencia_parcela      integer,                   -- SequenciaParcPagContrato (vazia quando o operador não escolheu)
  sequencia_item_contrato integer,
  versao_contrato        integer,
  codigo_produto         text,
  nome_produto           text,
  valor                  numeric(18,2),             -- ValorProduto
  primary key (codigo_empresa_filial, chave_movestq, sequencia),
  foreign key (codigo_empresa_filial, chave_movestq)
    references public.contratos_nf (codigo_empresa_filial, chave_movestq) on delete cascade
);
create index contratos_nf_item_contrato_idx on public.contratos_nf_item (numero_contrato, sequencia_parcela);

-- ---------------------------------------------------------------------
-- 2. RPC da Edge — fila de leitura
--    Fonte da lista: rastreio_nf (mantida pelo sync-parcelas-pagar-cron, passo B2).
--    nova           = NF do tipo ainda não lida
--    nova_tentativa = falhou antes e já passou o tempo de espera
--    releitura      = lida há mais de 20 h e lançada nos últimos p_releitura_dias (pega correções)
-- ---------------------------------------------------------------------
create function public.contratos_nf_fila(p_limite integer default 40,
                                         p_tipos text[] default array['E0000238'],
                                         p_releitura_dias integer default 45)
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('chave_movestq', f.chave_movestq, 'motivo', f.motivo)
                            order by f.prioridade, f.data_movimento desc nulls last, f.chave_movestq desc), '[]'::jsonb)
    from (
      select r.chave_movestq, r.data_movimento,
             case when n.chave_movestq is null then 'nova'
                  when n.situacao = 'erro' then 'nova_tentativa'
                  else 'releitura' end as motivo,
             case when n.chave_movestq is null then 1 when n.situacao = 'erro' then 2 else 3 end as prioridade
        from rastreio_nf r
        left join contratos_nf n
          on n.codigo_empresa_filial = r.codigo_empresa_filial and n.chave_movestq = r.chave_movestq
       where r.codigo_empresa_filial = '1.01'
         and r.codigo_tipo_lanc = any (p_tipos)
         and (   (n.chave_movestq is null and r.status is distinct from 'nao_encontrada')
              or (n.situacao = 'erro' and (n.proxima_em is null or n.proxima_em <= now()))
              or (n.situacao in ('lida', 'nao_encontrada')
                  and r.data_movimento >= current_date - p_releitura_dias
                  and n.lida_em < now() - interval '20 hours'
                  and (n.proxima_em is null or n.proxima_em <= now())))
       order by 4, r.data_movimento desc nulls last, r.chave_movestq desc
       limit greatest(coalesce(p_limite, 40), 0)
    ) f
$$;

-- ---------------------------------------------------------------------
-- 3. RPC da Edge — grava a resposta do MovEstq/Load
--    Guardas: corpo nulo = NF excluída (marca, não apaga); objeto sem Chave = erro do Alvo
--    (não grava nada); Chave/filial diferentes da pedida = recusa.
-- ---------------------------------------------------------------------
create function public.contratos_nf_gravar(p_chave bigint, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_old    contratos_nf%rowtype;
  v_existe boolean;
  v_hash   text;
  v_itens  integer;
begin
  if p_chave is null then
    raise exception 'chave da NF vazia';
  end if;

  select * into v_old from contratos_nf
   where codigo_empresa_filial = '1.01' and chave_movestq = p_chave for update;
  v_existe := found;

  -- 200 com corpo nulo = NF excluída no Alvo (mesma regra do sync-parcelas-pagar-cron v10)
  if p_payload is null or jsonb_typeof(p_payload) = 'null' then
    insert into contratos_nf as n (codigo_empresa_filial, chave_movestq, situacao, ausente_desde, lida_em)
    values ('1.01', p_chave, 'nao_encontrada', now(), now())
    on conflict (codigo_empresa_filial, chave_movestq) do update
       set situacao = 'nao_encontrada', ausente_desde = coalesce(n.ausente_desde, now()), lida_em = now(),
           tentativas = 0, proxima_em = null, ultimo_erro = null;
    return jsonb_build_object('resultado', 'nao_encontrada');
  end if;

  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'resposta do Alvo não é um objeto JSON (NF %)', p_chave;
  end if;
  if not (p_payload ? 'Chave') or coalesce(p_payload->>'Chave', '') = '' then
    raise exception 'resposta do Alvo sem NF (chave %): %', p_chave,
      coalesce(p_payload->>'Message', left(p_payload::text, 300));
  end if;
  if (p_payload->>'Chave') !~ '^\d+$' or (p_payload->>'Chave')::bigint <> p_chave
     or p_payload->>'CodigoEmpresaFilial' is distinct from '1.01' then
    raise exception 'a NF recebida (% %) não é a pedida (1.01 %)',
      p_payload->>'CodigoEmpresaFilial', p_payload->>'Chave', p_chave;
  end if;

  v_hash := md5(p_payload::text);

  insert into contratos_nf as n (
    codigo_empresa_filial, chave_movestq, numero, especie, serie, codigo_entidade, codigo_tipo_lanc,
    data_movimento, data_emissao, valor_documento, lancado_por, digitado_em, rateio, parcelas_nf,
    payload_hash, payload_alvo, situacao, tentativas, proxima_em, ultimo_erro, lida_em, ausente_desde)
  values (
    '1.01', p_chave, p_payload->>'Numero', p_payload->>'Especie', p_payload->>'Serie',
    p_payload->>'CodigoEntidade', p_payload->>'CodigoTipoLanc',
    contratos__dt(p_payload->>'DataMovimento'), contratos__dt(p_payload->>'DataEmissao'),
    nullif(p_payload->>'ValorDocumento', '')::numeric, p_payload->>'CodigoUsuario',
    case when left(coalesce(p_payload->>'DataHoraDigitacao', ''), 4) > '1900'
         then (p_payload->>'DataHoraDigitacao')::timestamptz end,
    coalesce((select jsonb_agg(jsonb_build_object(
                       'classe', cl->>'CodigoClasseRecDesp', 'cc', r->>'CodigoCentroCtrl',
                       'valor', nullif(r->>'Valor', '')::numeric, 'percentual', nullif(r->>'Percentual', '')::numeric)
                     order by cl->>'CodigoClasseRecDesp', r->>'CodigoCentroCtrl')
                from jsonb_array_elements(coalesce(p_payload->'MovEstqClasseRecDespChildList', '[]'::jsonb)) cl,
                     jsonb_array_elements(coalesce(cl->'RateioMovEstqChildList', '[]'::jsonb)) r), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object(
                       'sequencia', contratos__int(x->>'Sequencia'), 'duplicata', x->>'NumeroDuplicata',
                       'vencimento', contratos__dt(x->>'DataVencimento'), 'valor', nullif(x->>'ValorParcela', '')::numeric)
                     order by contratos__int(x->>'Sequencia'))
                from jsonb_array_elements(coalesce(p_payload->'ParcPagMovEstqChildList', '[]'::jsonb)) x), '[]'::jsonb),
    v_hash, p_payload, 'lida', 0, null, null, now(), null)
  on conflict (codigo_empresa_filial, chave_movestq) do update set
    numero = excluded.numero, especie = excluded.especie, serie = excluded.serie,
    codigo_entidade = excluded.codigo_entidade, codigo_tipo_lanc = excluded.codigo_tipo_lanc,
    data_movimento = excluded.data_movimento, data_emissao = excluded.data_emissao,
    valor_documento = excluded.valor_documento, lancado_por = excluded.lancado_por,
    digitado_em = excluded.digitado_em, rateio = excluded.rateio, parcelas_nf = excluded.parcelas_nf,
    payload_hash = excluded.payload_hash, payload_alvo = excluded.payload_alvo,
    situacao = 'lida', tentativas = 0, proxima_em = null, ultimo_erro = null, lida_em = now(), ausente_desde = null;

  if not v_existe or v_old.payload_hash is distinct from v_hash then
    delete from contratos_nf_item where codigo_empresa_filial = '1.01' and chave_movestq = p_chave;
    insert into contratos_nf_item (codigo_empresa_filial, chave_movestq, sequencia, numero_contrato, sequencia_parcela,
                                   sequencia_item_contrato, versao_contrato, codigo_produto, nome_produto, valor)
    select '1.01', p_chave, contratos__int(it->>'Sequencia'), it->>'NumeroContrato',
           contratos__int(it->>'SequenciaParcPagContrato'), contratos__int(it->>'SequenciaItemContrato'),
           contratos__int(it->>'NumeroVersaoContrato'), it->>'CodigoProduto', it->>'NomeProduto',
           nullif(it->>'ValorProduto', '')::numeric
      from jsonb_array_elements(coalesce(p_payload->'ItemMovEstqChildList', '[]'::jsonb)) it
     where coalesce(it->>'NumeroContrato', '') <> ''
       and contratos__int(it->>'Sequencia') is not null;
  end if;

  select count(*) into v_itens from contratos_nf_item where codigo_empresa_filial = '1.01' and chave_movestq = p_chave;

  return jsonb_build_object(
    'resultado', case when not v_existe then 'nova'
                      when v_old.payload_hash is distinct from v_hash then 'alterada'
                      else 'sem_mudanca' end,
    'itens_contrato', v_itens);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. RPC da Edge — falha ao ler a NF: espera 15 min, 1 h, 6 h, 24 h; na 5ª, estacionada.
-- ---------------------------------------------------------------------
create function public.contratos_nf_registrar_falha(p_chave bigint, p_erro text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_t int; v_s text;
begin
  if p_chave is null then
    raise exception 'chave da NF vazia';
  end if;
  insert into contratos_nf as n (codigo_empresa_filial, chave_movestq, situacao, tentativas, proxima_em, ultimo_erro)
  values ('1.01', p_chave, 'erro', 1, now() + interval '15 minutes', left(coalesce(p_erro, '(sem mensagem)'), 2000))
  on conflict (codigo_empresa_filial, chave_movestq) do update set
    tentativas  = n.tentativas + 1,
    ultimo_erro = left(coalesce(p_erro, '(sem mensagem)'), 2000),
    situacao    = case when n.situacao = 'lida' and n.tentativas + 1 < 5 then 'lida'   -- releitura que falhou: mantém o que já foi lido
                       when n.tentativas + 1 >= 5 then 'estacionada' else 'erro' end,
    proxima_em  = now() + case n.tentativas + 1 when 1 then interval '15 minutes'
                                                when 2 then interval '1 hour'
                                                when 3 then interval '6 hours'
                                                else interval '24 hours' end
  returning tentativas, situacao into v_t, v_s;
  return jsonb_build_object('tentativas', v_t, 'situacao', v_s);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. RPC da tela — execução das parcelas de um contrato
--    Situação da parcela: prevista (sem NF) · nf_sem_titulo (NF lida, título ainda não está no
--    espelho do financeiro) · a_pagar · paga_parcial · paga.
--    Parcela da NF: a informada no item; senão a de mesmo vencimento do título; senão a única
--    parcela livre do mês — marcada 'deduzida'. Sem dedução: vai para nfs_sem_parcela.
--    Centro de custo: realizado = rateio das NFs da parcela; previsto = rateio do contrato.
-- ---------------------------------------------------------------------
create function public.contrato_execucao(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  c     public.contratos%rowtype;
  j     jsonb;
  v_res jsonb;
begin
  if not (public._is_admin() or public.user_has_permission(auth.uid(), 'contratos.access')) then
    raise exception 'Sem permissão para Contratos' using errcode = '42501';
  end if;

  select * into c from public.contratos where id = p_id;
  if not found then
    return null;
  end if;
  select v.payload_alvo into j from public.contratos_versao v where v.contrato_id = c.id and v.versao = c.versao;
  j := coalesce(j, '{}'::jsonb);

  with
  parc as (
    select contratos__int(pp->>'Sequencia') as seq,
           contratos__dt(pp->>'Competencia') as competencia,
           contratos__dt(pp->>'DataVencimento') as vencimento,
           nullif(pp->>'Valor', '')::numeric as valor,
           case when pp->>'ChaveDocFin' ~ '^\d+$' then (pp->>'ChaveDocFin')::bigint end as chave_projecao
      from jsonb_array_elements(coalesce(j->'ParcPagContratoChildList', '[]'::jsonb)) pp),
  -- previsto: rateio do contrato, em % do total
  cc_prev as (
    select r->>'CodigoCentroCtrl' as cc, sum(nullif(r->>'Valor', '')::numeric) as v
      from jsonb_array_elements(coalesce(j->'ContratoClasseRecDespChildList', '[]'::jsonb)) cl,
           jsonb_array_elements(coalesce(cl->'RateioContratoChildList', '[]'::jsonb)) r
     group by 1),
  cc_prev_pct as (
    select cc, round(100 * v / nullif(sum(v) over (), 0), 2) as pct from cc_prev),
  -- itens de NF ligados a este contrato, somados por NF e parcela informada
  itens as (
    select i.chave_movestq, i.sequencia_parcela, sum(i.valor) as valor
      from contratos_nf_item i
      join contratos_nf n on n.codigo_empresa_filial = i.codigo_empresa_filial and n.chave_movestq = i.chave_movestq
     where i.codigo_empresa_filial = c.codigo_empresa_filial
       and i.numero_contrato = c.numero_alvo
       and n.ausente_desde is null
     group by 1, 2),
  -- títulos reais das NFs (pela ChaveMovEstq)
  tit as (
    select f.chave_movestq,
           jsonb_agg(jsonb_build_object(
             'chave_docfin', f.chave_docfin, 'numero', f.numero, 'vencimento', f.data_vencimento,
             'situacao', f.codigo_situacao, 'nome_situacao', f.nome_situacao,
             'data_pagamento', f.data_pagamento, 'valor', f.valor_original, 'valor_pago', f.valor_pago,
             'movimento_bancario', f.numero_mov_ctrl_banc)
             order by f.data_vencimento, f.chave_docfin, f.sequencia, f.parcial) as titulos,
           min(f.data_vencimento) as venc_min,
           count(*) as n,
           count(*) filter (where f.codigo_situacao = '02.002') as n_pagos,
           max(f.data_pagamento) as ultimo_pagamento,
           sum(coalesce(f.valor_pago, 0)) as valor_pago
      from fin_parcelas_pagar f
     where f.codigo_empresa_filial_movestq = c.codigo_empresa_filial
       and f.chave_movestq in (select chave_movestq from itens)
       and f.projecao is distinct from 'Sim'
       and f.ausente_no_alvo_em is null
     group by 1),
  -- parcela final de cada (NF, parcela informada)
  vinc as (
    select it.chave_movestq, it.sequencia_parcela, it.valor,
           coalesce(it.sequencia_parcela, ex.seq, case when mo.n = 1 then mo.seq end) as seq,
           case when it.sequencia_parcela is not null then 'informada'
                when coalesce(ex.seq, case when mo.n = 1 then mo.seq end) is not null then 'deduzida' end as vinculo,
           x.venc_ref
      from itens it
      left join tit t on t.chave_movestq = it.chave_movestq
      join contratos_nf n on n.codigo_empresa_filial = c.codigo_empresa_filial and n.chave_movestq = it.chave_movestq
      cross join lateral (select coalesce(t.venc_min, contratos__dt(n.parcelas_nf->0->>'vencimento')) as venc_ref) x
      left join lateral (select p.seq from parc p
                          where it.sequencia_parcela is null and p.vencimento = x.venc_ref
                          order by p.seq limit 1) ex on true
      left join lateral (select min(p.seq) as seq, count(*) as n from parc p
                          where it.sequencia_parcela is null and ex.seq is null
                            and date_trunc('month', p.vencimento) = date_trunc('month', x.venc_ref)
                            and not exists (select 1 from itens i2 where i2.sequencia_parcela = p.seq)) mo on true),
  nf_det as (
    select v.seq, v.chave_movestq, v.valor, v.vinculo,
           jsonb_build_object(
             'chave_movestq', n.chave_movestq, 'numero', n.numero, 'especie', n.especie,
             'data_lancamento', n.data_movimento, 'lancado_por', n.lancado_por,
             'valor', v.valor, 'vinculo', v.vinculo,
             'titulos', coalesce(t.titulos, '[]'::jsonb)) as nf,
           t.n as n_tit, t.n_pagos, t.ultimo_pagamento, t.valor_pago, n.rateio
      from vinc v
      join contratos_nf n on n.codigo_empresa_filial = c.codigo_empresa_filial and n.chave_movestq = v.chave_movestq
      left join tit t on t.chave_movestq = v.chave_movestq),
  -- realizado por parcela: rateio das NFs, em % do total
  cc_real as (
    select d.seq, r->>'cc' as cc, sum(nullif(r->>'valor', '')::numeric) as v
      from nf_det d cross join jsonb_array_elements(d.rateio) r
     where d.seq is not null
     group by 1, 2),
  cc_real_pct as (
    select seq, cc, round(100 * v / nullif(sum(v) over (partition by seq), 0), 2) as pct from cc_real),
  por_parc as (
    select p.seq, p.competencia, p.vencimento, p.valor, p.chave_projecao,
           count(d.chave_movestq) as n_nfs,
           coalesce(sum(d.valor), 0) as valor_nfs,
           coalesce(jsonb_agg(d.nf order by (d.nf->>'data_lancamento'), d.chave_movestq) filter (where d.chave_movestq is not null), '[]'::jsonb) as nfs,
           bool_or(d.vinculo = 'deduzida') as tem_deduzida,
           coalesce(sum(d.n_tit), 0) as n_tit,
           coalesce(sum(d.n_pagos), 0) as n_pagos,
           bool_or(d.chave_movestq is not null and coalesce(d.n_tit, 0) = 0) as nf_sem_titulo,
           max(d.ultimo_pagamento) as ultimo_pagamento,
           coalesce(sum(d.valor_pago), 0) as valor_pago
      from parc p
      left join nf_det d on d.seq = p.seq
     group by 1, 2, 3, 4, 5),
  linhas as (
    select pp.*,
           case when pp.n_nfs = 0 then 'prevista'
                when pp.n_tit = 0 then 'nf_sem_titulo'
                when pp.n_pagos = pp.n_tit then 'paga'
                when pp.n_pagos > 0 then 'paga_parcial'
                else 'a_pagar' end as situacao,
           (select coalesce(jsonb_agg(jsonb_build_object('cc', r.cc, 'nome', k.name, 'percentual', r.pct) order by r.pct desc, r.cc), '[]'::jsonb)
              from cc_real_pct r left join cost_centers k on k.erp_code = r.cc where r.seq = pp.seq) as cc_realizado,
           -- diferente = algum CC só de um lado, ou % diferente em mais de 1 ponto (arredondamento)
           exists (select 1 from cc_real_pct r where r.seq = pp.seq)
             and exists (select 1
                           from (select cc, pct from cc_real_pct where seq = pp.seq) r
                           full join cc_prev_pct p on p.cc = r.cc
                          where r.cc is null or p.cc is null or abs(r.pct - p.pct) > 1) as cc_diferente,
           proj.codigo_situacao as projecao_situacao, proj.realizado as projecao_realizado
      from por_parc pp
      left join lateral (select f.codigo_situacao, f.realizado from fin_parcelas_pagar f
                          where f.codigo_empresa_filial = c.codigo_empresa_filial and f.chave_docfin = pp.chave_projecao
                          order by f.sequencia, f.parcial limit 1) proj on true)
  select jsonb_build_object(
    'contrato', jsonb_build_object('id', c.id, 'numero_alvo', c.numero_alvo, 'status', c.status, 'integracao', c.integracao),
    'centro_custo_previsto', (select coalesce(jsonb_agg(jsonb_build_object('cc', p.cc, 'nome', k.name, 'percentual', p.pct) order by p.pct desc, p.cc), '[]'::jsonb)
                                from cc_prev_pct p left join cost_centers k on k.erp_code = p.cc),
    'parcelas', (select coalesce(jsonb_agg(jsonb_build_object(
                    'sequencia', l.seq, 'competencia', l.competencia, 'vencimento', l.vencimento, 'valor', l.valor,
                    'situacao', l.situacao,
                    'pago_em', case when l.situacao = 'paga' then l.ultimo_pagamento end,
                    'valor_pago', l.valor_pago, 'valor_nfs', l.valor_nfs,
                    'nfs', l.nfs,
                    'projecao', case when l.chave_projecao is not null then jsonb_build_object(
                                  'chave_docfin', l.chave_projecao, 'situacao', l.projecao_situacao, 'realizado', l.projecao_realizado) end,
                    'centro_custo', l.cc_realizado,
                    'avisos', to_jsonb(array_remove(array[
                       case when l.n_nfs = 0 and l.vencimento < current_date then 'vencida_sem_nf' end,
                       case when l.tem_deduzida then 'parcela_nao_informada' end,
                       case when l.n_nfs > 1 then 'mais_de_uma_nf' end,
                       case when l.n_nfs > 0 and abs(l.valor_nfs - coalesce(l.valor, 0)) > 0.01 then 'valor_diferente' end,
                       case when l.cc_diferente then 'cc_diferente' end,
                       case when l.nf_sem_titulo then 'nf_sem_titulo' end], null)))
                  order by l.seq), '[]'::jsonb) from linhas l),
    'nfs_sem_parcela', (select coalesce(jsonb_agg(d.nf order by (d.nf->>'data_lancamento'), d.chave_movestq), '[]'::jsonb)
                          from nf_det d where d.seq is null),
    'resumo', (select jsonb_build_object(
                  'parcelas', count(*),
                  'pagas', count(*) filter (where situacao = 'paga'),
                  'a_pagar', count(*) filter (where situacao in ('a_pagar', 'paga_parcial', 'nf_sem_titulo')),
                  'previstas', count(*) filter (where situacao = 'prevista'),
                  'vencidas_sem_nf', count(*) filter (where situacao = 'prevista' and vencimento < current_date),
                  'valor_pago', coalesce(sum(valor_pago), 0))
                 from linhas),
    'atualizado', jsonb_build_object(
       'nfs_lidas_ate', (select max(lida_em) from contratos_nf),
       'titulos_lidos_ate', (select max(sincronizado_em) from fin_parcelas_pagar))
  ) into v_res;

  return v_res;
end;
$function$;

-- ---------------------------------------------------------------------
-- 6. Segurança
--    Tabelas: RLS ligado; leitura direta só admin; escrita só service_role (Edge).
--    Funções: o default do schema concede EXECUTE a anon/authenticated NOMINALMENTE —
--    revogar com a assinatura completa (CLAUDE.md).
-- ---------------------------------------------------------------------
alter table public.contratos_nf      enable row level security;
alter table public.contratos_nf_item enable row level security;

create policy contratos_nf_admin_select      on public.contratos_nf      for select to authenticated using (_is_admin());
create policy contratos_nf_item_admin_select on public.contratos_nf_item for select to authenticated using (_is_admin());

revoke all on public.contratos_nf, public.contratos_nf_item from anon;
revoke insert, update, delete, truncate, references, trigger
    on public.contratos_nf, public.contratos_nf_item
  from authenticated;

revoke execute on function public.contratos_nf_fila(integer, text[], integer)   from public, anon, authenticated;
revoke execute on function public.contratos_nf_gravar(bigint, jsonb)            from public, anon, authenticated;
revoke execute on function public.contratos_nf_registrar_falha(bigint, text)    from public, anon, authenticated;
grant  execute on function public.contratos_nf_fila(integer, text[], integer)   to service_role;
grant  execute on function public.contratos_nf_gravar(bigint, jsonb)            to service_role;
grant  execute on function public.contratos_nf_registrar_falha(bigint, text)    to service_role;

revoke execute on function public.contrato_execucao(uuid) from public, anon;
grant  execute on function public.contrato_execucao(uuid) to authenticated;
