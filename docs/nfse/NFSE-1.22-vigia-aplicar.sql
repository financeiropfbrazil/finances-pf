-- =====================================================================
-- NFSE-1.22 — Vigia de nota cancelada lançada, na porta do boleto do Klaus
-- Projeto: hbtggrbauguukewiknew. Pedido do Pedro (01/12/2026): "Perfeita a função de verificar as notas canceladas.
--   Eu quero sim" / "Não precisa tentar automatizar pagamentos. Apenas indicar a nota cancelada, está perfeito."
-- Por quê: em 01/12 havia 2 NFS-e canceladas no fisco, lançadas no Alvo, com o título em aberto e vencido (Orienteme
--   14246, R$ 2.597,06, lançada em 23/11, quase um mês depois do cancelamento; Axis 1372, R$ 1.215,24), as duas com a
--   nota substituta também lançada: risco de pagar duas vezes. O indicador da tela existe desde a NFSE-1.7, mas ninguém
--   olha todo dia; o Klaus responde quando o Pedro pergunta e confere no Alvo.
-- O que muda (só leitura; o Klaus só AVISA — não mexe em título, lançamento nem pagamento):
--   (1) função public.nfse_vigia_cancelada(p_chave) — execução só da service role (a Edge):
--       sem chave → as NFS-e canceladas/substituídas no fisco (ADN) com lançamento no Alvo, cada uma com o lançamento
--       e o título (pago/em aberto, pela leitura do contas a pagar), o motivo do cancelamento, a nota substituta (a do
--       evento de substituição, ou as outras notas do mesmo prestador emitidas até 30 dias depois do cancelamento) e o
--       alarme falso provável (outra nota VÁLIDA do mesmo prestador com o mesmo número: o vínculo do Hub é por número,
--       então o lançamento dela aparece também na cancelada — casos SocialMed 2 e Trajano 1);
--       com chave → a situação no fisco de UMA nota (a que o Klaus vai lançar).
--   (2) registro da porta: acao 'canceladas' e resultado 'nota_cancelada' (a Edge v3 recusa entregar o boleto de nota
--       cancelada ou substituída no fisco).
-- Limites (ditos na resposta): só enxerga notas que chegam ao ADN (~95%); o cancelamento leva de minutos a 1–2 dias
--   para aparecer; o "pago/em aberto" é o da última leitura do contas a pagar (campo titulos_lidos_em).
-- Rollback: NFSE-1.22-vigia-rollback.sql (depois de publicar de novo a Edge v2).
-- =====================================================================
begin;

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if to_regclass('public.v_nfse_recebida') is null or to_regclass('public.nfse_boleto_entrega') is null then
    raise exception 'v_nfse_recebida ou nfse_boleto_entrega não existe — conferir antes de aplicar';
  end if;
  if to_regprocedure('public.nfse_vigia_cancelada(text)') is not null then
    raise exception 'nfse_vigia_cancelada(text) já existe — conferir antes de aplicar';
  end if;
  if (select pg_get_constraintdef(oid) from pg_constraint
       where conrelid = 'public.nfse_boleto_entrega'::regclass and conname = 'nfse_boleto_entrega_acao_check')
     is distinct from 'CHECK ((acao = ANY (ARRAY[''boleto''::text, ''fila''::text])))' then
    raise exception 'A regra de acao do registro não é a da NFSE-1.21 — conferir antes de aplicar';
  end if;
  if (select pg_get_constraintdef(oid) from pg_constraint
       where conrelid = 'public.nfse_boleto_entrega'::regclass and conname = 'nfse_boleto_entrega_resultado_check')
     is distinct from 'CHECK ((resultado = ANY (ARRAY[''entregue''::text, ''sem_boleto''::text, ''chave_invalida''::text, ''limite''::text, ''erro''::text])))' then
    raise exception 'A regra de resultado do registro não é a da NFSE-1.20 — conferir antes de aplicar';
  end if;
end $$;

-- (2) Registro da porta: a ação nova e o resultado novo.
alter table public.nfse_boleto_entrega drop constraint nfse_boleto_entrega_acao_check;
alter table public.nfse_boleto_entrega add constraint nfse_boleto_entrega_acao_check
  check (acao in ('boleto', 'fila', 'canceladas'));
alter table public.nfse_boleto_entrega drop constraint nfse_boleto_entrega_resultado_check;
alter table public.nfse_boleto_entrega add constraint nfse_boleto_entrega_resultado_check
  check (resultado in ('entregue', 'sem_boleto', 'chave_invalida', 'limite', 'erro', 'nota_cancelada'));
comment on column public.nfse_boleto_entrega.acao is
  'NFSE-1.21/1.22: boleto = PDF do boleto de uma nota; fila = notas prontas para lançar; canceladas = notas canceladas no fisco e lançadas no Alvo.';

-- (1) A função do vigia.
create function public.nfse_vigia_cancelada(p_chave text default null)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
-- NFSE-1.22 (PLANO-NFSE.md). Só a Edge entregar-boleto-nfse chama (service role). Só leitura.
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

comment on function public.nfse_vigia_cancelada(text) is
  'NFSE-1.22 (PLANO-NFSE.md): NFS-e canceladas ou substituídas no fisco (ADN) e lançadas no Alvo, com título, motivo, '
  'substituta e alarme falso provável; com p_chave, a situação no fisco de uma nota. Só para a Edge entregar-boleto-nfse '
  '(service role). Só leitura: o Klaus só avisa.';

-- Só a service role (a Edge). O padrão do banco concede EXECUTE nominalmente a anon e authenticated em função nova.
revoke all on function public.nfse_vigia_cancelada(text) from public;
revoke all on function public.nfse_vigia_cancelada(text) from anon;
revoke all on function public.nfse_vigia_cancelada(text) from authenticated;
grant execute on function public.nfse_vigia_cancelada(text) to service_role;

commit;
