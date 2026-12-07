-- =====================================================================
-- NFSE-1.22-A — Ajuste do vigia: código do fornecedor no Alvo na resposta
-- Projeto: hbtggrbauguukewiknew. Origem: 1º uso pelo Klaus (01/12/2026, 13h28): "Não consegui conferir essas duas
--   direto no Alvo porque não tenho o código desses fornecedores." A consulta do gateway (gateway_nfse.py conferir)
--   pede o código de 7 dígitos; a porta passa a trazê-lo em alvo.codigo_entidade (do MovEstq lido pelo Hub, ou do
--   título). Nenhuma outra mudança: mesmo resultado, mais um campo.
-- create or replace mantém dono, ACL (só service_role executa) e comentário. Trava: o corpo atual tem de ser o da 1.22.
-- Rollback: aplicar de novo o corpo da NFSE-1.22 (NFSE-1.22-vigia-aplicar.sql, só o bloco da função, com
--   "create or replace") — md5 do corpo da 1.22: e327f4b95af237748f28d027a78a43b5.
-- =====================================================================
begin;

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if (select md5(prosrc) from pg_proc where oid = 'public.nfse_vigia_cancelada(text)'::regprocedure)
     is distinct from 'e327f4b95af237748f28d027a78a43b5' then
    raise exception 'O corpo de nfse_vigia_cancelada não é o da NFSE-1.22 — conferir antes de aplicar';
  end if;
end $$;

create or replace function public.nfse_vigia_cancelada(p_chave text default null)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
-- NFSE-1.22 e 1.22-A (PLANO-NFSE.md). Só a Edge entregar-boleto-nfse chama (service role). Só leitura.
declare
  v_lidas jsonb;
  v_nota  jsonb;
  v_lista jsonb;
begin
  v_lidas := jsonb_build_object(
    'gerado_em', now(),
    -- Cancelamentos: última leitura do ADN sem erro. Lançamentos e títulos: últimas leituras do Alvo pelo Hub.
    'adn_lido_em', (select max(r.finished_at) from public.sync_runs r
                     where r.job_type = 'nfse_adn' and coalesce(r.total_erros, 0) = 0),
    'lancamentos_lidos_em', (select max(rn.carregado_em) from public.rastreio_nf rn where rn.codigo_empresa_filial = '1.01'),
    'titulos_lidos_em', (select max(f.sincronizado_em) from public.fin_parcelas_pagar f));

  -- Uma nota: a que o Klaus vai lançar está cancelada ou substituída no fisco?
  if p_chave is not null then
    select jsonb_build_object(
             'encontrada', true, 'chave_acesso', v.chave_acesso, 'numero', v.numero,
             'prestador_nome', v.prestador_nome, 'prestador_doc', v.prestador_doc, 'data_emissao', v.data_emissao,
             'valor_servico', v.valor_servico, 'situacao_fisco', v.situacao_fisco, 'cancelada_em', v.cancelada_em,
             'motivo', ev.motivo, 'chave_substituta', ev.chave_substituta, 'situacao_alvo', v.situacao_alvo)
      into v_nota
      from public.v_nfse_recebida v
      left join lateral (
        select left(nullif(btrim(replace(substring(e.xml from '<xMotivo>([^<]*)</xMotivo>'), '&amp;', '&')), ''), 200) as motivo,
               substring(e.xml from '<chSubstituta>([0-9]{50})</chSubstituta>') as chave_substituta
          from public.nfse_adn_doc e
         where e.chave_acesso = v.chave_acesso and e.tipo_documento = 'EVENTO'
           and e.tipo_evento in ('CANCELAMENTO', 'CANCELAMENTO_POR_SUBSTITUICAO')
         order by e.gerado_em desc limit 1) ev on v.situacao_fisco <> 'normal'
     where v.chave_acesso = p_chave;
    return v_lidas || jsonb_build_object(
      'nota', coalesce(v_nota, jsonb_build_object('encontrada', false, 'chave_acesso', p_chave)));
  end if;

  -- A lista: canceladas ou substituídas no fisco, com lançamento no Alvo.
  with v as materialized (
    select * from public.v_nfse_recebida
  ), alvo as (
    select * from v
     where v.situacao_fisco <> 'normal'
       and v.situacao_alvo in ('lancada_nfse', 'lancada_outra_especie', 'lancada_sem_titulo')
  ), item as (
    select a.cancelada_em,
           jsonb_build_object(
             'chave_acesso', a.chave_acesso, 'numero', a.numero, 'prestador_nome', a.prestador_nome,
             'prestador_doc', a.prestador_doc, 'data_emissao', a.data_emissao,
             'valor_servico', a.valor_servico, 'valor_liquido', a.valor_liquido,
             'situacao_fisco', a.situacao_fisco, 'cancelada_em', a.cancelada_em, 'motivo', ev.motivo,
             -- Provável alarme falso: outra nota VÁLIDA do mesmo prestador com o mesmo número. O vínculo do Hub é
             -- por número, então o lançamento é provavelmente o dela (confirmar no Alvo pelo valor e pela data).
             'classificacao', case when jsonb_array_length(mn.lista) > 0 then 'provavel_alarme_falso'
                                   else 'cancelada_e_lancada' end,
             'mesmo_numero_valida', mn.lista,
             'alvo', jsonb_build_object(
               'situacao', a.situacao_alvo, 'vinculo', a.alvo_vinculo, 'numero', a.alvo_doc_numero,
               'chave_movestq', a.alvo_chave_movestq, 'chave_docfin', a.alvo_chave_docfin,
               -- NFSE-1.22-A: o código do fornecedor no Alvo (7 dígitos), para o Klaus conferir com gateway_nfse.py conferir.
               'codigo_entidade', coalesce(
                 (select r.codigo_entidade from public.rastreio_nf r
                   where r.chave_movestq = a.alvo_chave_movestq and r.codigo_empresa_filial = '1.01' limit 1),
                 (select f.codigo_entidade from public.fin_parcelas_pagar f
                   where f.chave_docfin = a.alvo_chave_docfin and f.codigo_entidade is not null limit 1)),
               'especies', a.alvo_especies, 'data_entrada', a.alvo_data_entrada, 'valor', a.alvo_valor,
               'parcelas', a.alvo_parcelas, 'pagamento', a.alvo_pagamento, 'pedido', a.alvo_pedido),
             'lancada_depois_do_cancelamento',
               a.alvo_data_entrada > (a.cancelada_em at time zone 'America/Sao_Paulo')::date,
             -- O valor do Alvo bate com o bruto ou o líquido da nota? Retenção lançada só no Alvo deixa false sem ser
             -- alarme falso (Ramos e Amato 3330: R$ 7.200 na nota, R$ 6.757,20 no Alvo).
             'valor_confere',
               abs(a.alvo_valor - a.valor_servico) <= 0.05 or abs(a.alvo_valor - a.valor_liquido) <= 0.05,
             'chave_substituta', ev.chave_substituta,
             'substituta', (
               select jsonb_build_object(
                        'chave_acesso', s.chave_acesso, 'numero', s.numero, 'data_emissao', s.data_emissao,
                        'valor_servico', s.valor_servico, 'situacao_fisco', s.situacao_fisco,
                        'situacao_alvo', s.situacao_alvo, 'chave_movestq', s.alvo_chave_movestq,
                        'pagamento', s.alvo_pagamento)
                 from v s where s.chave_acesso = ev.chave_substituta),
             -- Sem evento de substituição: as outras notas válidas do mesmo prestador, da emissão da cancelada até
             -- 30 dias depois do cancelamento, as de valor mais parecido primeiro (o Klaus diz qual parece a nova).
             'outras_notas_do_prestador', case when ev.chave_substituta is not null then '[]'::jsonb else (
               select coalesce(jsonb_agg(x.j order by x.dif, x.data_emissao), '[]'::jsonb)
                 from (select jsonb_build_object(
                                'chave_acesso', o.chave_acesso, 'numero', o.numero, 'data_emissao', o.data_emissao,
                                'valor_servico', o.valor_servico, 'situacao_alvo', o.situacao_alvo,
                                'chave_movestq', o.alvo_chave_movestq, 'pagamento', o.alvo_pagamento) as j,
                              abs(o.valor_servico - a.valor_servico) as dif, o.data_emissao
                         from v o
                        where o.prestador_doc = a.prestador_doc and o.chave_acesso <> a.chave_acesso
                          and o.situacao_fisco = 'normal'
                          and o.data_emissao between a.data_emissao
                                                 and (a.cancelada_em at time zone 'America/Sao_Paulo')::date + 30
                        order by abs(o.valor_servico - a.valor_servico), o.data_emissao
                        limit 5) x) end) as j
      from alvo a
      left join lateral (
        select left(nullif(btrim(replace(substring(e.xml from '<xMotivo>([^<]*)</xMotivo>'), '&amp;', '&')), ''), 200) as motivo,
               substring(e.xml from '<chSubstituta>([0-9]{50})</chSubstituta>') as chave_substituta
          from public.nfse_adn_doc e
         where e.chave_acesso = a.chave_acesso and e.tipo_documento = 'EVENTO'
           and e.tipo_evento in ('CANCELAMENTO', 'CANCELAMENTO_POR_SUBSTITUICAO')
         order by e.gerado_em desc limit 1) ev on true
      left join lateral (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'chave_acesso', o.chave_acesso, 'data_emissao', o.data_emissao,
                 'valor_servico', o.valor_servico, 'valor_liquido', o.valor_liquido) order by o.data_emissao), '[]'::jsonb) as lista
          from v o
         where o.prestador_doc = a.prestador_doc and ltrim(o.numero, '0') = ltrim(a.numero, '0')
           and o.chave_acesso <> a.chave_acesso and o.situacao_fisco = 'normal') mn on true
  )
  select coalesce(jsonb_agg(i.j order by i.cancelada_em desc), '[]'::jsonb) into v_lista from item i;

  return v_lidas || jsonb_build_object(
    'fonte', 'Cancelamentos lidos do Ambiente Nacional da NFS-e (ADN) pelo Hub. Notas que não chegam ao ADN (~5%) não aparecem. Pago/em aberto = última leitura do contas a pagar (titulos_lidos_em).',
    'resumo', jsonb_build_object(
      'total', jsonb_array_length(v_lista),
      'cancelada_e_lancada', (select count(*) from jsonb_array_elements(v_lista) x where x->>'classificacao' = 'cancelada_e_lancada'),
      'provavel_alarme_falso', (select count(*) from jsonb_array_elements(v_lista) x where x->>'classificacao' = 'provavel_alarme_falso'),
      'em_aberto', (select count(*) from jsonb_array_elements(v_lista) x
                     where x->>'classificacao' = 'cancelada_e_lancada' and x->'alvo'->>'pagamento' in ('em_aberto', 'parcial'))),
    'notas', v_lista);
end;
$$;

commit;

-- Conferência (só leitura): 6 notas com código; anon sem EXECUTE.
select (select count(*) from jsonb_array_elements(public.nfse_vigia_cancelada()->'notas') x where x->'alvo'->>'codigo_entidade' ~ '^[0-9]{7}$') as notas_com_codigo,
       jsonb_array_length(public.nfse_vigia_cancelada()->'notas') as notas,
       has_function_privilege('anon', 'public.nfse_vigia_cancelada(text)', 'execute') as anon_executa;
