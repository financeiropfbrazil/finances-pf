-- =====================================================================
-- CT-5 — Contratos: permissão, papel e consultas da tela (só leitura)
-- PLANO-CONTRATOS.md §4.3 e §5. Molde: sql/VND-7-vendas-tela.sql.
-- Projeto: hbtggrbauguukewiknew (Financial Hub).
-- Rollback: sql/CT-5-contratos-tela-rollback.sql · Conferência: sql/CT-5-contratos-tela-verificar.sql
--
-- O que cria:
--   1. permissão `contratos.access` e papel `gestor_contratos` ("Gestor de Contratos"), ligados;
--      nenhum usuário recebe o papel aqui (atribuição pela tela de usuários — decisão do Pedro, P5);
--   2. `_contratos_filtrados` — filtro comum (interno, sem EXECUTE para anon/authenticated);
--   3. RPCs de leitura, SECURITY DEFINER com gate explícito (admin ou contratos.access):
--      contratos_listar  — lista com filtros (data do contrato OU vigência), resumo e paginação;
--      contrato_detalhe  — um contrato para o modal (§5), já SEM os campos que enganam (§3.4).
-- O que NÃO faz: nenhuma escrita em contratos*, nenhuma policy nova, nada para anon.
-- As tabelas contratos* continuam com leitura direta só para admin (RLS do CT-2).
--
-- Decisões do Pedro (04/12/2026): ordem decrescente pelo número do Alvo; filtro De/Até por
-- "Data do contrato" (padrão) ou "Vigência" = vigentes em algum momento do período, com o
-- fim da vigência = data de PRORROGAÇÃO (a final como reserva).
-- =====================================================================

do $$
begin
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
              and proname in ('_contratos_filtrados', 'contratos_listar', 'contrato_detalhe')) then
    raise exception 'CT-5: funções já existem — o script não foi feito para reaplicar';
  end if;
  if not exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname = 'contratos') then
    raise exception 'CT-5: public.contratos não existe (CT-2 não aplicado)';
  end if;
end
$$;

-- 1) Permissão e papel -------------------------------------------------
insert into public.hub_permissions (codigo, nome, descricao, modulo)
select 'contratos.access',
       'Ver contratos',
       'Contratos › Lista de Contratos: lista e detalhe dos contratos do Alvo (espelho, só leitura).',
       'contratos'
 where not exists (select 1 from public.hub_permissions where codigo = 'contratos.access');

insert into public.hub_roles (codigo, nome, descricao, modulo, is_system)
select 'gestor_contratos',
       'Gestor de Contratos',
       'Vê os contratos do Alvo (Contratos › Lista de Contratos), sem alterar nada.',
       'contratos',
       false
 where not exists (select 1 from public.hub_roles where codigo = 'gestor_contratos');

insert into public.hub_role_permissions (role_id, permission_id)
select r.id, p.id
  from public.hub_roles r
  join public.hub_permissions p on p.codigo = 'contratos.access'
 where r.codigo = 'gestor_contratos'
   and not exists (select 1 from public.hub_role_permissions x where x.role_id = r.id and x.permission_id = p.id);

-- 2) Filtro comum (interno) --------------------------------------------
-- p_base 'contrato' (padrão): data_contrato no período.
-- p_base 'vigencia': vigente em algum momento do período (sobreposição de intervalos);
--   fim = data de prorrogação, senão a final; sem fim = vigência aberta.
-- p_de / p_ate nulos = sem limite daquele lado.
-- p_busca: número (só dígitos), descrição, código ou nome/CNPJ da entidade.
create function public._contratos_filtrados(
  p_de date, p_ate date, p_base text, p_status text[], p_busca text, p_incluir_excluidos boolean)
returns setof public.contratos
language sql
stable
set search_path to 'public'
as $function$
  select c.*
    from public.contratos c
   where (coalesce(p_incluir_excluidos, true) or c.ausente_desde is null)
     and (p_status is null or c.status = any(p_status))
     and (case coalesce(p_base, 'contrato')
            when 'vigencia' then
                  (p_ate is null or c.inicio_vigencia is null or c.inicio_vigencia <= p_ate)
              and (p_de is null or coalesce(c.prorrogacao_vigencia, c.fim_vigencia) is null
                   or coalesce(c.prorrogacao_vigencia, c.fim_vigencia) >= p_de)
            else
                  (p_de is null or c.data_contrato >= p_de)
              and (p_ate is null or c.data_contrato <= p_ate)
          end)
     and (nullif(btrim(p_busca), '') is null
          or (btrim(p_busca) ~ '^\d{1,18}$' and c.numero = btrim(p_busca)::bigint)
          or c.codigo_entidade = btrim(p_busca)
          or c.descricao ilike '%' || btrim(p_busca) || '%'
          or exists (select 1 from public.compras_entidades_cache e
                      where e.codigo_entidade = c.codigo_entidade
                        and (e.nome ilike '%' || btrim(p_busca) || '%'
                             or coalesce(e.nome_fantasia, '') ilike '%' || btrim(p_busca) || '%'
                             or (length(regexp_replace(p_busca, '\D', '', 'g')) >= 5
                                 and coalesce(regexp_replace(e.cnpj, '\D', '', 'g'), '')
                                     like '%' || regexp_replace(p_busca, '\D', '', 'g') || '%'))));
$function$;

revoke execute on function public._contratos_filtrados(date, date, text, text[], text, boolean) from public, anon, authenticated;

-- 3a) Lista -------------------------------------------------------------
create function public.contratos_listar(
  p_de date default null,
  p_ate date default null,
  p_base text default 'contrato',
  p_status text[] default null,
  p_busca text default null,
  p_incluir_excluidos boolean default true,
  p_limit integer default 500,
  p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 500), 1), 5000);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_res    jsonb;
begin
  if not (public._is_admin() or public.user_has_permission(auth.uid(), 'contratos.access')) then
    raise exception 'Sem permissão para Contratos' using errcode = '42501';
  end if;
  if coalesce(p_base, 'contrato') not in ('contrato', 'vigencia') then
    raise exception 'Base de data inválida (use contrato ou vigencia)' using errcode = '22023';
  end if;
  if p_de is not null and p_ate is not null and p_ate < p_de then
    raise exception 'Período inválido' using errcode = '22023';
  end if;

  with filtrada as (
    select * from public._contratos_filtrados(p_de, p_ate, p_base, p_status, p_busca, p_incluir_excluidos)
  ), pagina as (
    select f.* from filtrada f
     order by f.numero desc nulls last
     limit v_limit offset v_offset
  )
  select jsonb_build_object(
    'total', (select count(*) from filtrada),
    'ultima_leitura_alvo', (select max(c.ultima_leitura_lista_em) from public.contratos c),
    'ultima_rodada', (select jsonb_build_object('fim', r.finished_at, 'erros', r.total_erros, 'origem', r.triggered_by)
                        from public.sync_runs r
                       where r.job_type = 'contratos' and r.finished_at is not null
                       order by r.finished_at desc limit 1),
    'pendentes_detalhe', (select count(*) from public.contratos c where c.detalhe_status <> 'carregado'),
    'resumo', jsonb_build_object(
      'contratos', (select count(*) from filtrada),
      'valor_atual', (select coalesce(round(sum(valor_atual), 2), 0) from filtrada where ausente_desde is null),
      'excluidos_no_alvo', (select count(*) from filtrada where ausente_desde is not null),
      'por_status', (select coalesce(jsonb_agg(x order by x.contratos desc, x.status), '[]'::jsonb)
                       from (select coalesce(status, '(sem status)') as status, count(*) as contratos,
                                    round(sum(valor_atual), 2) as valor
                               from filtrada where ausente_desde is null group by 1) x)
    ),
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object(
                  'id', p.id, 'numero', p.numero, 'numero_alvo', p.numero_alvo, 'descricao', p.descricao,
                  'codigo_entidade', p.codigo_entidade, 'entidade_nome', e.nome, 'entidade_cnpj', e.cnpj,
                  'status', p.status, 'contrato_pag_rec', p.contrato_pag_rec, 'data_contrato', p.data_contrato,
                  'inicio_vigencia', p.inicio_vigencia, 'fim_vigencia', p.fim_vigencia,
                  'prorrogacao_vigencia', p.prorrogacao_vigencia,
                  'fim_efetivo', coalesce(p.prorrogacao_vigencia, p.fim_vigencia),
                  'valor_inicial', p.valor_inicial, 'valor_aditivo', p.valor_aditivo, 'valor_atual', p.valor_atual,
                  'moeda_codigo', p.moeda_codigo,
                  'situacao_hub', p.situacao_hub, 'ausente_desde', p.ausente_desde, 'detalhe_status', p.detalhe_status)
                order by p.numero desc nulls last), '[]'::jsonb)
                 from pagina p
                 left join public.compras_entidades_cache e on e.codigo_entidade = p.codigo_entidade)
  ) into v_res;
  return v_res;
end;
$function$;

revoke execute on function public.contratos_listar(date, date, text, text[], text, boolean, integer, integer) from public, anon;
grant  execute on function public.contratos_listar(date, date, text, text[], text, boolean, integer, integer) to authenticated;

-- 3b) Detalhe (modal, §5) ------------------------------------------------
-- NÃO devolve (§3.4/§5): DataAprovacao (vazia mesmo aprovado), UserProximoAprovador fora de
-- 'Em Espera', status da versão e do item, períodos do histórico de status, ValorSaldo e
-- ValorExecutado das parcelas, ValorReal, DataCotacaoMoeda.
create function public.contrato_detalhe(p_id uuid)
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
    return null;  -- contrato não existe no espelho
  end if;
  select v.payload_alvo into j from public.contratos_versao v where v.contrato_id = c.id and v.versao = c.versao;
  j := coalesce(j, '{}'::jsonb);  -- versão 0 = detalhe ainda não lido: só o cabeçalho da lista

  select jsonb_build_object(
    'contrato', jsonb_build_object(
      'id', c.id, 'numero', c.numero, 'numero_alvo', c.numero_alvo, 'descricao', c.descricao,
      'status', c.status, 'contrato_pag_rec', c.contrato_pag_rec,
      'codigo_tipo_contrato', c.codigo_tipo_contrato,
      'tipo_contrato', case c.codigo_tipo_contrato when '001' then 'Prestação de Serviço' end,
      'data_contrato', c.data_contrato, 'cadastrado_por', c.cadastrado_por, 'moeda_codigo', c.moeda_codigo,
      'objeto', c.objeto,
      'arquivo', nullif(regexp_replace(coalesce(j->'Contrato1Object'->>'ArquivosContrato', ''), '^.*[\\/]', ''), ''),
      'aguardando_aprovacao_de',
        case when c.status = 'Em Espera' then nullif(j->'ContratoUserFieldsObject'->>'UserProximoAprovador', '') end,
      'situacao_hub', c.situacao_hub, 'ausente_desde', c.ausente_desde, 'versao', c.versao,
      'detalhe_status', c.detalhe_status,
      'lido_do_alvo_em', greatest(c.ultima_leitura_lista_em, c.ultima_leitura_detalhe_em)),
    'entidade', (select jsonb_build_object('codigo', c.codigo_entidade, 'nome', e.nome,
                                           'nome_fantasia', e.nome_fantasia, 'cnpj', e.cnpj)
                   from (select 1) um
                   left join public.compras_entidades_cache e on e.codigo_entidade = c.codigo_entidade),
    'valores', jsonb_build_object('inicial', c.valor_inicial, 'aditivo', c.valor_aditivo,
                                  'atual', c.valor_atual, 'total', c.valor_total),
    'vigencia', jsonb_build_object('inicio', c.inicio_vigencia, 'fim', c.fim_vigencia,
                                   'prorrogacao', c.prorrogacao_vigencia,
                                   'fim_efetivo', coalesce(c.prorrogacao_vigencia, c.fim_vigencia),
                                   'tipo', c.tipo_vigencia, 'renovacao', c.tipo_renovacao),
    'pagamento', jsonb_build_object('periodo_vencimento', c.periodo_vencimento, 'dia_base', c.dia_base_pagamento,
                                    'tipo_vencimento', j->>'TipoVencimento', 'codigo_cond_pag', c.codigo_cond_pag,
                                    'integracao', c.integracao),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                  'sequencia', (it->>'Sequencia')::integer,
                  'codigo_produto', it->>'CodigoProduto', 'nome_produto', sp.nome_produto,
                  'quantidade', (it->>'Quantidade')::numeric, 'unidade', it->>'CodigoProdUnidMed',
                  'valor_unitario', (it->>'ValorUnitario')::numeric, 'valor_atual', (it->>'ValorAtual')::numeric,
                  'vigencia_inicial', public.contratos__dt(it->>'VigenciaInicial'),
                  'vigencia_final', public.contratos__dt(it->>'VigenciaFinal'))
                order by (it->>'Sequencia')::integer), '[]'::jsonb)
                from jsonb_array_elements(coalesce(j->'ItemContratoChildList', '[]'::jsonb)) it
                left join public.stock_products sp on sp.codigo_produto = it->>'CodigoProduto'),
    'classes', (select coalesce(jsonb_agg(jsonb_build_object(
                    'codigo_classe', cl->>'CodigoClasseRecDesp', 'nome_classe', cr.nome,
                    'valor', (cl->>'Valor')::numeric,
                    'rateio', (select coalesce(jsonb_agg(jsonb_build_object(
                                   'codigo_cc', r->>'CodigoCentroCtrl', 'nome_cc', cc.name,
                                   'percentual', (r->>'Percentual')::numeric, 'valor', (r->>'Valor')::numeric)
                                 order by r->>'CodigoCentroCtrl'), '[]'::jsonb)
                                 from jsonb_array_elements(coalesce(cl->'RateioContratoChildList', '[]'::jsonb)) r
                                 left join public.cost_centers cc on cc.erp_code = r->>'CodigoCentroCtrl'))
                  order by cl->>'CodigoClasseRecDesp'), '[]'::jsonb)
                  from jsonb_array_elements(coalesce(j->'ContratoClasseRecDespChildList', '[]'::jsonb)) cl
                  left join public.classes_rec_desp cr on cr.codigo = cl->>'CodigoClasseRecDesp'),
    'parcelas', (select coalesce(jsonb_agg(jsonb_build_object(
                     'sequencia', (pp->>'Sequencia')::integer,
                     'competencia', public.contratos__dt(pp->>'Competencia'),
                     'vencimento', public.contratos__dt(pp->>'DataVencimento'),
                     'valor', (pp->>'Valor')::numeric,
                     'chave_docfin', case when pp->>'ChaveDocFin' ~ '^\d+$' then (pp->>'ChaveDocFin')::bigint end,
                     'tipo', pp->>'Tipo')
                   order by (pp->>'Sequencia')::integer), '[]'::jsonb)
                   from jsonb_array_elements(coalesce(j->'ParcPagContratoChildList', '[]'::jsonb)) pp),
    'resumo_parcelas', (select jsonb_build_object(
                           'quantidade', count(*),
                           'soma', coalesce(round(sum((pp->>'Valor')::numeric), 2), 0),
                           'com_titulo_no_financeiro', count(*) filter (where pp->>'ChaveDocFin' ~ '^\d+$'),
                           'soma_igual_valor_atual',
                             coalesce(round(sum((pp->>'Valor')::numeric), 2), 0) = round(coalesce(c.valor_atual, 0), 2))
                          from jsonb_array_elements(coalesce(j->'ParcPagContratoChildList', '[]'::jsonb)) pp),
    -- Linha do tempo: trocas de status (quem/quando) + histórico em texto. As aprovações e
    -- reprovações são gravadas pelo usuário RIOSOFT; o nome da pessoa vem do texto
    -- ("Aprovação de Contrato - FLAVIO.DIAS"; "Usuário 1ª Reprovação: HUGO.MAFFEI … Motivo Reprovação: …").
    'historico', (select coalesce(jsonb_agg(t.h order by t.quando, t.ordem), '[]'::jsonb)
                    from (select (hs->>'DataHoraStatus')::timestamptz as quando, 1 as ordem,
                                 jsonb_build_object('quando', (hs->>'DataHoraStatus')::timestamptz, 'tipo', 'status',
                                                    'status', hs->>'Status', 'usuario', hs->>'CodigoUsuario') as h
                            from jsonb_array_elements(coalesce(j->'ContratoHistStatusChildList', '[]'::jsonb)) hs
                          union all
                          select (hc->>'Data')::timestamptz, 2,
                                 jsonb_build_object(
                                   'quando', (hc->>'Data')::timestamptz,
                                   'tipo', case when hc->>'Texto' ~* 'reprova' then 'reprovacao'
                                                when hc->>'Texto' ~* '^\s*aprovação de contrato' then 'aprovacao'
                                                else 'registro' end,
                                   'pessoa', case when hc->>'Texto' ~* 'reprova'
                                                    then substring(hc->>'Texto' from 'Reprovação:\s*([A-Za-z0-9._-]+)')
                                                  when hc->>'Texto' ~* '^\s*aprovação de contrato'
                                                    then substring(hc->>'Texto' from 'Aprovação de Contrato\s*-\s*([A-Za-z0-9._-]+)')
                                             end,
                                   'motivo', case when hc->>'Texto' ~* 'reprova'
                                                    then nullif(btrim(substring(hc->>'Texto' from 'Motivo Reprovação:\s*([^\n]*)')), '')
                                             end,
                                   'texto', hc->>'Texto', 'usuario', hc->>'CodigoUsuario')
                            from jsonb_array_elements(coalesce(j->'HistContratoChildList', '[]'::jsonb)) hc) t)
  ) into v_res;

  return v_res;
end;
$function$;

revoke execute on function public.contrato_detalhe(uuid) from public, anon;
grant  execute on function public.contrato_detalhe(uuid) to authenticated;
