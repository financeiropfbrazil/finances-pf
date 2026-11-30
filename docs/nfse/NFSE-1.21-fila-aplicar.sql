-- =====================================================================
-- NFSE-1.21 — Fila de notas prontas para lançar, na porta do boleto do Klaus
-- Projeto: hbtggrbauguukewiknew. Pedido do Pedro (30/11/2026): "se eu perguntar qual nota ele pode lançar, ou seja,
--   que tenha Pedido 100% Aprovado + Boleto anexado, ele consegue?" → "sim, mas não pode ser na mesma porta?" (sim).
-- Por quê: o Klaus não entra no Hub; o boleto anexado e a sugestão de pedido só existem aqui. A mesma porta
--   (Edge entregar-boleto-nfse, mesmo segredo, mesmo registro, mesmo limite e interruptor) passa a responder também
--   { "acao": "fila" }: as NFS-e NÃO lançadas no Alvo, não canceladas, COM boleto anexado (etapa 5), cada uma com os
--   pedidos candidatos (mesmo CNPJ ou raiz, abertos, em reais, com saldo em valor no espelho do Hub) e se cada um está
--   aprovado; o pedido sugerido (mesmo valor ou citado na nota) e a situação: pronta · pedido_nao_aprovado ·
--   pedido_a_definir (vários pedidos, nenhum com o mesmo valor nem citado) · sem_pedido. É só leitura e só para a Edge: o Klaus confere o pedido no Alvo (rota do gateway) antes da prévia.
-- Este arquivo: (1) coluna `acao` no registro (o padrão 'boleto' mantém a Edge v1 funcionando);
--   (2) função public.nfse_fila_lancamento() — execução só da service role (a Edge).
-- Rollback: NFSE-1.21-fila-rollback.sql.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if to_regclass('public.nfse_boleto_entrega') is null then
    raise exception 'nfse_boleto_entrega não existe — aplicar antes o NFSE-1.20';
  end if;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'nfse_boleto_entrega' and column_name = 'acao') then
    raise exception 'nfse_boleto_entrega.acao já existe — conferir antes de aplicar';
  end if;
  if to_regprocedure('public.nfse_fila_lancamento()') is not null then
    raise exception 'nfse_fila_lancamento() já existe — conferir antes de aplicar';
  end if;
end $$;

alter table public.nfse_boleto_entrega
  add column acao text not null default 'boleto' check (acao in ('boleto', 'fila'));
comment on column public.nfse_boleto_entrega.acao is
  'NFSE-1.21: boleto = entrega do PDF do boleto de uma nota; fila = lista das notas prontas para lançar (sem PDF).';

create function public.nfse_fila_lancamento()
returns jsonb
language plpgsql
stable
set search_path = public
as $$
-- NFSE-1.21 (PLANO-NFSE.md). Só a Edge entregar-boleto-nfse chama (service role). Só leitura.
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
    )
    select v.chave_acesso, v.numero, v.prestador_nome, v.prestador_doc, v.data_emissao, v.valor_servico,
           v.valor_liquido, v.dias_desde_emissao, v.situacao_fisco, b.anexado_em, b.qtd
      from public.v_nfse_recebida v
      join b on b.chave_acesso = v.chave_acesso
     where v.situacao_alvo = 'nao_lancada' and v.cancelada_em is null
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
$$;

comment on function public.nfse_fila_lancamento() is
  'NFSE-1.21 (PLANO-NFSE.md): NFS-e não lançadas no Alvo, não canceladas e com boleto anexado, com os pedidos '
  'candidatos e a aprovação de cada um. Só para a Edge entregar-boleto-nfse (acao = fila), service role. Só leitura.';

-- Só a service role (a Edge). O padrão do banco concede EXECUTE nominalmente a anon e authenticated em função nova.
revoke all on function public.nfse_fila_lancamento() from public;
revoke all on function public.nfse_fila_lancamento() from anon;
revoke all on function public.nfse_fila_lancamento() from authenticated;
grant execute on function public.nfse_fila_lancamento() to service_role;
