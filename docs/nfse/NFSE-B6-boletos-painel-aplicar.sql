-- =====================================================================
-- NFSE-B6 — tela Suprimentos → Boletos.   RODAR NO FINANCIAL HUB (hbtggrbauguukewiknew).
-- =====================================================================
-- Cria UMA função, só leitura: public.boletos_painel(). Não cria tabela, não altera nada, não fala com o Alvo.
-- Devolve:
--   boletos    → uma linha por boleto anexado: parcela do DocFin, valores, vencimentos, linha digitável, situação e motivos;
--   sem_boleto → uma linha por parcela EM ABERTO de NF-e/NFS-e sem boleto ligado, com a forma de pagamento do Alvo
--                (grupo_forma: boleto = BOLETO/DDA; indefinida = sem forma no Alvo; outra = cartão, PIX, adiantamento…).
-- Nota ainda não lançada no Alvo (sem título) e sem boleto não aparece: não há parcela a pagar.
-- "Enviado" vem da MESMA lista que o Cashflow busca (boleto_cashflow_lista): a regra do que sai mora num lugar só.
-- Gate: quem vê Notas Fiscais enxerga os boletos de NF-e; quem vê Notas de Serviço, os de NFS-e.
-- Rollback: NFSE-B6-boletos-painel-rollback.sql.
-- =====================================================================
do $guarda$
begin
  if to_regprocedure('public.boleto_cashflow_lista()') is null then
    raise exception 'Este arquivo é do Financial Hub, com a NFSE-B5 aplicada. Confira o projeto.';
  end if;
end $guarda$;

create or replace function public.boletos_painel()
returns jsonb
language plpgsql stable security definer set search_path to 'public', 'auth'
as $fn$
declare
  v_nfe boolean; v_nfse boolean; v_lista jsonb;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;
  v_nfe := public.nfe_pode_acessar();
  v_nfse := public.nfse_pode_acessar();
  if not (coalesce(v_nfe, false) or coalesce(v_nfse, false)) then
    raise exception 'Sem permissão de Notas Fiscais nem de Notas de Serviço' using errcode = '42501';
  end if;
  v_lista := public.boleto_cashflow_lista();

  return (
    with anexo as materialized (
      select 'nfe'::text as origem, id, chave_acesso, bucket_id, storage_path, nome_original, enviado_em
        from public.nfe_anexo where v_nfe and tipo = 'boleto' and removido_em is null and substituido_em is null
      union all
      select 'nfse', id, chave_acesso, bucket_id, storage_path, nome_original, enviado_em
        from public.nfse_anexo where v_nfse and tipo = 'boleto' and removido_em is null and substituido_em is null
    ), nota as materialized (
      select c.origem, c.chave_acesso, coalesce(n.numero::text, s.numero) as numero, coalesce(n.data_emissao::date, s.data_emissao::date) as emissao,
             coalesce(n.emitente_nome, replace(s.prestador_nome, '&amp;', '&')) as fornecedor
        from (select distinct origem, chave_acesso from anexo) c
        left join public.compras_nfe n on c.origem = 'nfe' and n.chave_acesso = c.chave_acesso
        left join lateral (
          select d.numero, d.data_emissao, d.prestador_nome from public.nfse_adn_doc d
           where c.origem = 'nfse' and d.tipo_documento = 'NFSE' and d.chave_acesso = c.chave_acesso
           order by d.nsu desc limit 1) s on true
    ), entregue as materialized (
      select e->>'filial' as filial, (e->>'chave_docfin')::bigint as chave_docfin, (e->>'sequencia')::integer as sequencia,
             (e->>'parcial')::integer as parcial, e->>'linha' as linha
        from jsonb_array_elements(v_lista->'boletos') e
    ), base as (
      select v.*, a.id as pdf_id, a.bucket_id, a.storage_path, a.nome_original, n.numero as nota, n.emissao, n.fornecedor as nota_fornecedor,
             b.linha_perfeita, b.confere_pagador, b.confere_beneficiario,
             coalesce(v.data_prorrogacao, v.data_vencimento) as programado,
             v.situacao = 'ligado' and v.classe_pagamento in ('pago', 'quitado_adto', 'baixa_sem_mov', 'agrupado') as baixada,
             v.situacao = 'ligado' and v.classe_pagamento = 'aberto' as aberta,
             e.linha is not null as na_lista
        from public.v_boleto_parcela v
        join anexo a on a.id = v.anexo_id and a.origem = v.origem
        join public.boleto_leitura b on b.anexo_id = v.anexo_id and b.linha_digitavel = v.linha_digitavel
        left join nota n on n.origem = v.origem and n.chave_acesso = v.chave_acesso
        left join entregue e on e.filial = v.codigo_empresa_filial and e.chave_docfin = v.chave_docfin
                            and e.sequencia = v.sequencia and e.parcial = v.parcial and e.linha = v.linha_digitavel
    ), aberta as materialized (
      select f.*, ltrim(f.doc_numero, '0') as num, coalesce(f.data_prorrogacao, f.data_vencimento) as programado
        from public.fin_parcelas_pagar f
       where f.codigo_situacao = '02.001' and f.ausente_no_alvo_em is null and coalesce(f.projecao, 'Não') <> 'Sim'
         and ((f.especie = 'NF-e' and v_nfe) or (f.especie = 'NFS-e' and v_nfse))
         and not exists (select 1 from public.boleto_parcela p
                          where p.situacao = 'ligado' and p.codigo_empresa_filial = f.codigo_empresa_filial and p.chave_docfin = f.chave_docfin
                            and p.sequencia = f.sequencia and p.parcial = coalesce(f.parcial, 0))
    ), nota_nfse as materialized (
      select distinct on (r.alvo_cnpj, ltrim(r.alvo_doc_numero, '0')) r.alvo_cnpj as cnpj, ltrim(r.alvo_doc_numero, '0') as num,
             r.chave_acesso, r.numero, r.data_emissao::date as emissao
        from public.v_nfse_recebida r where v_nfse and r.alvo_doc_numero is not null
       order by r.alvo_cnpj, ltrim(r.alvo_doc_numero, '0'), r.data_emissao desc
    ), nota_nfe as materialized (
      select distinct on (left(regexp_replace(c.emitente_cnpj, '\D', '', 'g'), 8), ltrim(c.numero::text, '0'))
             left(regexp_replace(c.emitente_cnpj, '\D', '', 'g'), 8) as raiz, ltrim(c.numero::text, '0') as num,
             c.chave_acesso, c.numero::text as numero, c.data_emissao::date as emissao
        from public.compras_nfe c where v_nfe
       order by left(regexp_replace(c.emitente_cnpj, '\D', '', 'g'), 8), ltrim(c.numero::text, '0'), c.data_emissao desc
    ), falta as (
      -- A espécie do Alvo manda; se a nota não estiver nela, procura na outra (NF-e lançada como NFS-e acontece).
      select t.*, case when t.especie = 'NF-e' then case when e.chave_acesso is not null then 'nfe' when s.chave_acesso is not null then 'nfse' else 'nfe' end
                       else case when s.chave_acesso is not null then 'nfse' when e.chave_acesso is not null then 'nfe' else 'nfse' end end as origem_nota,
             case when t.especie = 'NF-e' then coalesce(e.chave_acesso, s.chave_acesso) else coalesce(s.chave_acesso, e.chave_acesso) end as chave_acesso,
             case when t.especie = 'NF-e' then coalesce(e.numero, s.numero) else coalesce(s.numero, e.numero) end as nota,
             case when t.especie = 'NF-e' then coalesce(e.emissao, s.emissao) else coalesce(s.emissao, e.emissao) end as emissao_nota
        from aberta t
        left join nota_nfe  e on e.raiz = left(t.cpf_cnpj_entidade, 8) and e.num = t.num
        left join nota_nfse s on s.cnpj = t.cpf_cnpj_entidade and s.num = t.num
    )
    select jsonb_build_object(
      'gerado_em', now(),
      'titulos_lidos_em', v_lista->'titulos_lidos_em',
      'saida_ligada', coalesce((select s.enabled from public.sync_settings s where s.job_name = 'exportar-boletos-cashflow'), false),
      'ultima_entrega', (select jsonb_build_object('em', l.criado_em, 'quantidade', l.quantidade, 'valor', l.valor_total)
                           from public.boleto_cashflow_log l where l.resultado = 'entregue' order by l.id desc limit 1),
      'sem_leitura', (select coalesce(jsonb_agg(jsonb_build_object('origem', a.origem, 'nota', n.numero, 'fornecedor', n.fornecedor,
                                'arquivo', a.nome_original, 'status', coalesce(c.status, 'pendente'), 'erro', c.ultimo_erro) order by a.enviado_em desc), '[]'::jsonb)
                        from anexo a
                        left join public.boleto_leitura_controle c on c.anexo_id = a.id
                        left join nota n on n.origem = a.origem and n.chave_acesso = a.chave_acesso
                       where coalesce(c.status, 'pendente') <> 'lida'),
      'boletos', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', x.anexo_id::text || ':' || x.linha_digitavel,
          'situacao', case when x.baixada then 'pago' when x.na_lista then 'enviado' when x.situacao = 'sem_docfin' then 'sem_docfin'
                           when not x.pronta then 'conferir' else 'barrado' end,
          'motivos', case when x.baixada or x.na_lista then '[]'::jsonb else to_jsonb(array_remove(array[
              x.motivo,
              case when x.linha_perfeita is not true then 'a leitura não passou em todas as conferências' end,
              case when x.confere_beneficiario in ('igual_prestador', 'mesma_raiz') then null
                   when x.confere_beneficiario = 'diferente' then 'quem recebe no boleto não é o fornecedor da nota: ' || coalesce(x.beneficiario_nome, 'sem nome')
                   else 'não deu para conferir quem recebe o boleto' end,
              case when x.confere_pagador then null when x.confere_pagador is null then 'o CNPJ do pagador não aparece no boleto'
                   else 'o pagador do boleto não é a P&F' end,
              case when x.situacao = 'ligado' and x.liberada and not x.pronta then 'o título não está mais no Alvo' end,
              case when x.aberta and x.programado < v_hoje
                   then 'programado para ' || to_char(x.programado, 'DD/MM/YYYY') || ' e ainda em aberto: se já foi pago, falta a baixa no Alvo' end,
              case when x.situacao <> 'sem_docfin' and x.vencimento_boleto < v_hoje then 'o boleto venceu em ' || to_char(x.vencimento_boleto, 'DD/MM/YYYY') end,
              case when x.valor_pelo_bruto then 'o boleto está pelo valor bruto e o Alvo tem retenção' end], null)) end,
          'origem', x.origem, 'chave_acesso', x.chave_acesso, 'nota', x.nota, 'emissao', x.emissao,
          'fornecedor', coalesce(x.fornecedor, x.nota_fornecedor, x.beneficiario_nome), 'beneficiario', x.beneficiario_nome,
          'filial', x.codigo_empresa_filial, 'chave_docfin', x.chave_docfin, 'sequencia', x.sequencia, 'parcial', x.parcial, 'numero_parcela', x.numero_parcela,
          'valor_boleto', x.valor_boleto, 'valor_parcela', x.valor_parcela,
          'vencimento_boleto', x.vencimento_boleto, 'vencimento_alvo', x.data_vencimento, 'programado_para', x.data_prorrogacao,
          'vencimento_diverge', coalesce(x.vencimento_diverge, false),
          'classe_pagamento', case when x.situacao = 'ligado' then x.classe_pagamento end, 'data_pagamento', x.data_pagamento,
          'linha', x.linha_digitavel, 'linha_formatada', x.linha_formatada, 'banco', x.banco,
          'pdf', jsonb_build_object('id', x.pdf_id, 'bucket_id', x.bucket_id, 'storage_path', x.storage_path, 'nome_original', x.nome_original))
        order by x.vencimento_boleto, x.chave_docfin, x.sequencia, x.anexo_id), '[]'::jsonb) from base x),
      'sem_boleto', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', 'sem:' || y.codigo_empresa_filial || ':' || y.chave_docfin || ':' || y.sequencia || ':' || coalesce(y.parcial, 0),
          'situacao', 'sem_boleto',
          'forma', nullif(regexp_replace(regexp_replace(coalesce(y.tipo_cobranca, ''), '^\d+\s*-\s*', ''), '^-+$', ''), ''),
          'grupo_forma', case when y.tipo_cobranca ~* 'BOLETO|DDA' then 'boleto'
                              when coalesce(y.tipo_cobranca, '') ~ '^\d*\s*-*\s*-*$' then 'indefinida' else 'outra' end,
          'motivos', to_jsonb(array_remove(array[
              case when y.chave_acesso is null then 'a nota não foi encontrada no Hub'
                   when exists (select 1 from public.boleto_parcela p where p.chave_acesso = y.chave_acesso and p.situacao <> 'ligado')
                     then 'a nota tem boleto anexado aguardando conferência'
                   when exists (select 1 from public.boleto_parcela p where p.chave_acesso = y.chave_acesso)
                     then 'a nota tem boleto de outra parcela; falta o desta' end,
              case when y.programado < v_hoje
                   then 'programado para ' || to_char(y.programado, 'DD/MM/YYYY') || ' e ainda em aberto: se já foi pago, falta a baixa no Alvo' end], null)),
          'origem', y.origem_nota, 'chave_acesso', y.chave_acesso, 'nota', coalesce(y.nota, y.num), 'emissao', coalesce(y.emissao_nota, y.data_emissao::date),
          'fornecedor', y.nome_entidade, 'filial', y.codigo_empresa_filial, 'chave_docfin', y.chave_docfin, 'sequencia', y.sequencia,
          'parcial', coalesce(y.parcial, 0), 'numero_parcela', y.numero, 'valor_parcela', y.valor_original,
          'vencimento_alvo', y.data_vencimento, 'programado_para', y.data_prorrogacao)
        order by y.programado, y.chave_docfin, y.sequencia), '[]'::jsonb) from falta y))
  );
end;
$fn$;
revoke execute on function public.boletos_painel() from public, anon;
grant  execute on function public.boletos_painel() to authenticated, service_role;
comment on function public.boletos_painel() is 'Tela Suprimentos → Boletos (NFSE-B6). Só leitura; gate de Notas Fiscais / Notas de Serviço por origem.';

select 'Consulta da tela Boletos pronta' as resultado;
