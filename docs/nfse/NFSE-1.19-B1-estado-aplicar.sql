-- =====================================================================
-- NFSE-1.19-B1 — estado "lançada sem título no financeiro" (lancada_sem_titulo)
-- Projeto: hbtggrbauguukewiknew. OK do Pedro: "sim, pode seguir com a B1" (30/11/2026). Prompt: docs/nfse/NFSE-1.19-PROMPT.md.
-- Pré-requisito (já em produção): Edge sync-parcelas-pagar-cron v10 + NFSE-1.19-B1-releitura-aplicar.sql — o rastreio_nf
--   passou a marcar 'nao_encontrada' o MovEstq excluído no Alvo e a reler os suspeitos.
-- Problema: nota lançada no Alvo sem título no contas a pagar (ex.: Telefônica com IntegradoFinanceiro = Não) aparecia
--   "não lançada" — a view só olha o espelho do contas a pagar.
-- Solução: CTE mov_sem_titulo — MovEstq 'ok' do rastreio_nf do mesmo cadastro do prestador (código de entidade), com o
--   número da nota e o mesmo valor (serviço ou líquido, ±R$ 0,01), nota emitida dentro do período do espelho. Só vale
--   quando nenhuma regra achou título: situacao_alvo = 'lancada_sem_titulo', alvo_vinculo = 'lancamento_sem_titulo',
--   alvo_chave_movestq / alvo_data_entrada / alvo_especies / alvo_valor / alvo_doc_numero do MovEstq. Sem coluna nova.
--   As 3 funções que contam "lançada" (nfse_recebidas_listar: lancadas e canceladas_e_lancadas; nfse_relatorio_etapas:
--   lancada; nfse_relatorio_questor: lancado_em) passam a incluir o estado novo.
-- Comparado antes de aplicar (30/11, view temporária): 5 notas mudam, todas nao_lancada → lancada_sem_titulo —
--   FIESP 504 (MovEstq 21601) e TELEFONICA CLOUD 2316568, 2366855, 2418055, 2476827 (19215, 20773, 21252, 22199);
--   VR 196772 fica sem_dado_alvo (nota de 2025, antes do espelho); a Alfacont 40 (22637, nao_encontrada) não entra.
--   0 outra diferença; 1 linha por nota; tempo da view ~0,84 s → ~0,87 s.
-- Rollback: NFSE-1.19-B1-estado-rollback.sql.
-- =====================================================================

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if (select md5(pg_get_viewdef('public.v_nfse_recebida'::regclass, true))) <> 'adfb54e131826ab9fd7265b98dd68a81' then
    raise exception 'v_nfse_recebida mudou desde a NFSE-1.19-A (30/11) — conferir antes de aplicar';
  end if;
end $$;

create or replace view public.v_nfse_recebida with (security_invoker = on) as
 WITH nota AS NOT MATERIALIZED (
         SELECT d.nsu,
            d.chave_acesso,
            d.numero,
            ltrim(d.numero, '0'::text) AS num,
            d.data_emissao,
            d.prestador_doc,
            replace(d.prestador_nome, '&amp;'::text, '&'::text) AS prestador_nome,
            d.cmun_emissor,
            NULLIF(btrim(replace("substring"(d.xml, '<xLocEmi>([^<]*)</xLocEmi>'::text), '&amp;'::text, '&'::text)), ''::text) AS municipio_emissor,
            d.tomador_doc,
            d.intermediario_doc,
            d.valor_servico,
            d.valor_liquido,
            d.gerado_em,
            d.xml
           FROM nfse_adn_doc d
          WHERE d.tipo_documento = 'NFSE'::text AND d.papel_pf = 'tomador'::text
        ), evento AS (
         SELECT e.chave_acesso,
            bool_or(e.tipo_evento = 'CANCELAMENTO_POR_SUBSTITUICAO'::text) AS substituida,
            max(e.gerado_em) AS cancelada_em
           FROM nfse_adn_doc e
          WHERE e.tipo_documento = 'EVENTO'::text AND (e.tipo_evento = ANY (ARRAY['CANCELAMENTO'::text, 'CANCELAMENTO_POR_SUBSTITUICAO'::text]))
          GROUP BY e.chave_acesso
        ), limite AS (
         SELECT min(f.data_vencimento) AS inicio
           FROM fin_parcelas_pagar f
        ), titulo AS (
         SELECT f.cpf_cnpj_entidade AS cnpj,
            ltrim(f.doc_numero, '0'::text) AS num,
            bool_or(f.especie = 'NFS-e'::text) AS tem_nfse,
            string_agg(DISTINCT f.especie, ', '::text) AS especies,
            min(f.chave_docfin) AS chave_docfin,
            min(f.chave_movestq) AS chave_movestq,
            min(f.data_entrada) AS data_entrada,
            sum(f.valor_original) AS valor,
            count(*) AS parcelas,
            count(*) FILTER (WHERE c.classe = ANY (ARRAY['pago'::text, 'quitado_adto'::text])) AS pagas,
            count(*) FILTER (WHERE c.classe = 'aberto'::text) AS abertas,
            count(*) FILTER (WHERE c.classe = 'agrupado'::text) AS agrupadas,
            min(f.pedido_numero) AS pedido_titulo,
            min(f.doc_numero) AS doc_numero,
            bool_and(COALESCE(f.projecao, 'Não'::text) = 'Sim'::text) AS so_projecao
           FROM fin_parcelas_pagar f
             CROSS JOIN LATERAL ( SELECT rastreio_classe_pagamento(f.codigo_situacao, f.numero_mov_ctrl_banc, f.tipo_cobranca) AS classe) c
          WHERE f.ausente_no_alvo_em IS NULL
          GROUP BY f.cpf_cnpj_entidade, (ltrim(f.doc_numero, '0'::text))
        ), citavel AS (
         -- NFSE-1.2-B: título que pode ser achado pela citação na nota (número com 6+ dígitos, nunca projeção)
         SELECT t.*,
            ltrim(regexp_replace(t.num, '\D'::text, ''::text, 'g'::text), '0'::text) AS num_dig
           FROM titulo t
          WHERE NOT t.so_projecao AND length(ltrim(regexp_replace(t.num, '\D'::text, ''::text, 'g'::text), '0'::text)) >= 6
        ), por_numero AS (
         SELECT n.chave_acesso,
            t.cnpj, t.num, t.tem_nfse, t.especies, t.chave_docfin, t.chave_movestq, t.data_entrada, t.valor, t.parcelas,
            t.pagas, t.abertas, t.agrupadas, t.pedido_titulo, t.doc_numero,
            'numero'::text AS vinculo
           FROM nota n
             JOIN titulo t ON t.cnpj = n.prestador_doc AND t.num = n.num
        ), por_citacao AS (
         -- NFSE-1.2-B: sem título pelo número, vale o título do mesmo CNPJ cujo número a própria nota cita na descrição
         -- (ex.: Microsoft "G168240607 - …" lançada como DIV 168240607), com o mesmo valor
         SELECT DISTINCT ON (n.chave_acesso) n.chave_acesso,
            t.cnpj, t.num, t.tem_nfse, t.especies, t.chave_docfin, t.chave_movestq, t.data_entrada, t.valor, t.parcelas,
            t.pagas, t.abertas, t.agrupadas, t.pedido_titulo, t.doc_numero,
            'citado_na_nota'::text AS vinculo
           FROM nota n
             JOIN citavel t ON t.cnpj = n.prestador_doc
          WHERE (abs(t.valor - n.valor_servico) <= 0.01 OR abs(t.valor - n.valor_liquido) <= 0.01)
            AND NOT EXISTS ( SELECT 1 FROM titulo t0 WHERE t0.cnpj = n.prestador_doc AND t0.num = n.num)
            AND concat_ws(' '::text, "substring"(n.xml, '<xDescServ>([^<]*)</xDescServ>'::text), "substring"(n.xml, '<xInfComp>([^<]*)</xInfComp>'::text))
                ~ (('(?<![0-9])0*'::text || t.num_dig) || '(?![0-9])'::text)
          ORDER BY n.chave_acesso, t.num
        ), por_raiz AS (
         -- NFSE-1.18: sem título pelo número no CNPJ da nota, vale o título de OUTRA filial do mesmo prestador
         -- (mesma raiz de CNPJ, 8 primeiros dígitos) com o mesmo número e o mesmo valor, nunca projeção
         -- (ex.: HORA PARK 3613133 — nota do CNPJ ...005798, lançada no Alvo no cadastro ...003159)
         SELECT DISTINCT ON (n.chave_acesso) n.chave_acesso,
            t.cnpj, t.num, t.tem_nfse, t.especies, t.chave_docfin, t.chave_movestq, t.data_entrada, t.valor, t.parcelas,
            t.pagas, t.abertas, t.agrupadas, t.pedido_titulo, t.doc_numero,
            'numero_outra_filial'::text AS vinculo
           FROM nota n
             JOIN titulo t ON left(t.cnpj, 8) = left(n.prestador_doc, 8) AND t.num = n.num AND t.cnpj <> n.prestador_doc
          WHERE length(n.prestador_doc) = 14 AND length(t.cnpj) = 14 AND NOT t.so_projecao
            AND (abs(t.valor - n.valor_servico) <= 0.01 OR abs(t.valor - n.valor_liquido) <= 0.01)
          ORDER BY n.chave_acesso, t.cnpj
        ), por_sem_ano AS (
         -- NFSE-1.18: número nacional com o prefixo do ano (AA + sequencial: 2600000000053) lançado no Alvo só com o
         -- sequencial (53) — mesmo CNPJ, mesmo valor, nunca projeção
         SELECT DISTINCT ON (n.chave_acesso) n.chave_acesso,
            t.cnpj, t.num, t.tem_nfse, t.especies, t.chave_docfin, t.chave_movestq, t.data_entrada, t.valor, t.parcelas,
            t.pagas, t.abertas, t.agrupadas, t.pedido_titulo, t.doc_numero,
            'numero_sem_ano'::text AS vinculo
           FROM nota n
             JOIN titulo t ON t.cnpj = n.prestador_doc AND t.num = ltrim(substr(n.numero, 3), '0'::text)
          WHERE n.numero ~ '^[0-9]{13,15}$'::text AND left(n.numero, 2) = to_char(n.data_emissao::timestamp, 'YY'::text)
            AND ltrim(substr(n.numero, 3), '0'::text) <> ''::text AND NOT t.so_projecao
            AND (abs(t.valor - n.valor_servico) <= 0.01 OR abs(t.valor - n.valor_liquido) <= 0.01)
          ORDER BY n.chave_acesso, t.num
        ), ent_doc AS (
         -- NFSE-1.19-A: código(s) do fornecedor no Alvo de cada CPF/CNPJ, pelo cadastro espelhado
         SELECT DISTINCT regexp_replace(c.cnpj, '\D'::text, ''::text, 'g'::text) AS doc,
            c.codigo_entidade
           FROM compras_entidades_cache c
          WHERE c.codigo_entidade IS NOT NULL AND c.cnpj IS NOT NULL
        ), doc_cod AS (
         -- NFSE-1.19-A: código do fornecedor no Alvo de cada CPF/CNPJ que aparece nos títulos (espelho do contas a pagar)
         SELECT DISTINCT f.cpf_cnpj_entidade AS cnpj,
            f.codigo_entidade
           FROM fin_parcelas_pagar f
          WHERE f.ausente_no_alvo_em IS NULL AND f.codigo_entidade IS NOT NULL
        ), por_cadastro AS (
         -- NFSE-1.19-A: sem título por nenhuma regra anterior, vale o título do MESMO CADASTRO do fornecedor no Alvo
         -- (mesmo código de entidade) com outro documento — ex.: MARIA TEREZA POLIZELO, nota pelo CNPJ e título no CPF
         -- do cadastro 0000036 —, com o mesmo número e o mesmo valor, nunca projeção. Reaproveita a agregação "titulo"
         -- (não agrega o contas a pagar de novo: a 1ª versão, com agregação própria, deixava a view ~50% mais lenta)
         SELECT DISTINCT ON (n.chave_acesso) n.chave_acesso,
            t.cnpj, t.num, t.tem_nfse, t.especies, t.chave_docfin, t.chave_movestq, t.data_entrada, t.valor, t.parcelas,
            t.pagas, t.abertas, t.agrupadas, t.pedido_titulo, t.doc_numero,
            'numero_mesmo_cadastro'::text AS vinculo
           FROM nota n
             JOIN ent_doc e ON e.doc = n.prestador_doc
             JOIN doc_cod m ON m.codigo_entidade = e.codigo_entidade AND m.cnpj <> n.prestador_doc
             JOIN titulo t ON t.cnpj = m.cnpj AND t.num = n.num
          WHERE NOT t.so_projecao
            AND (abs(t.valor - n.valor_servico) <= 0.01 OR abs(t.valor - n.valor_liquido) <= 0.01)
          ORDER BY n.chave_acesso, t.cnpj
        ), mov_sem_titulo AS (
         -- NFSE-1.19-B1: lançamento (MovEstq) que o espelho de lançamentos (rastreio_nf) confirma existir no Alvo —
         -- status 'ok', relido pela Edge v10 / rastreio_nf_marcar_releitura —, do mesmo cadastro do prestador, com o
         -- número da nota e o mesmo valor. Só é usado quando a nota não tem título no contas a pagar por nenhuma regra
         -- e foi emitida dentro do período do espelho (ex.: Telefônica lançada com IntegradoFinanceiro = Não)
         SELECT DISTINCT ON (n.chave_acesso) n.chave_acesso,
            r.chave_movestq, r.especie, r.data_entrada, r.valor_documento, r.numero
           FROM nota n
             JOIN ent_doc e ON e.doc = n.prestador_doc
             JOIN rastreio_nf r ON r.codigo_entidade = e.codigo_entidade AND ltrim(r.numero, '0'::text) = n.num
          WHERE r.codigo_empresa_filial = '1.01'::text AND r.status = 'ok'::text AND r.operacao IS DISTINCT FROM 'Saída'::text
            AND n.data_emissao >= (( SELECT l.inicio FROM limite l))
            AND (abs(r.valor_documento - n.valor_servico) <= 0.01 OR abs(r.valor_documento - n.valor_liquido) <= 0.01)
          ORDER BY n.chave_acesso, r.chave_movestq DESC
        ), vinculo AS (
         -- NFSE-1.18: 1 vínculo por nota, na ordem de confiança: número > citado na nota > outra filial > sem o ano > mesmo cadastro (1.19-A)
         SELECT DISTINCT ON (u.chave_acesso) u.*
           FROM ( SELECT 1 AS prioridade, por_numero.* FROM por_numero
                 UNION ALL
                  SELECT 2, por_citacao.* FROM por_citacao
                 UNION ALL
                  SELECT 3, por_raiz.* FROM por_raiz
                 UNION ALL
                  SELECT 4, por_sem_ano.* FROM por_sem_ano
                 UNION ALL
                  SELECT 5, por_cadastro.* FROM por_cadastro) u
          ORDER BY u.chave_acesso, u.prioridade
        )
 SELECT n.nsu,
    n.chave_acesso,
    n.numero,
    n.data_emissao,
    n.prestador_doc,
    n.prestador_nome,
    n.cmun_emissor,
    n.municipio_emissor,
    n.tomador_doc,
    n.intermediario_doc,
    n.valor_servico,
    n.valor_liquido,
    n.gerado_em,
        CASE
            WHEN ev.chave_acesso IS NULL THEN 'normal'::text
            WHEN ev.substituida THEN 'substituida'::text
            ELSE 'cancelada'::text
        END AS situacao_fisco,
    ev.cancelada_em,
        CASE
            WHEN t.tem_nfse THEN 'lancada_nfse'::text
            WHEN t.cnpj IS NOT NULL THEN 'lancada_outra_especie'::text
            WHEN n.data_emissao < (( SELECT l.inicio
               FROM limite l)) THEN 'sem_dado_alvo'::text
            WHEN m.chave_movestq IS NOT NULL THEN 'lancada_sem_titulo'::text
            ELSE 'nao_lancada'::text
        END AS situacao_alvo,
    COALESCE(t.especies, m.especie) AS alvo_especies,
    t.chave_docfin AS alvo_chave_docfin,
    COALESCE(t.chave_movestq, m.chave_movestq) AS alvo_chave_movestq,
    COALESCE(t.data_entrada, m.data_entrada) AS alvo_data_entrada,
    COALESCE(t.valor, m.valor_documento) AS alvo_valor,
    t.parcelas AS alvo_parcelas,
        CASE
            WHEN t.parcelas IS NULL THEN NULL::text
            WHEN t.pagas = t.parcelas THEN 'pago'::text
            WHEN t.abertas = t.parcelas THEN 'em_aberto'::text
            WHEN t.abertas > 0 THEN 'parcial'::text
            WHEN t.agrupadas > 0 THEN 'agrupado'::text
            ELSE 'baixa_sem_prova'::text
        END AS alvo_pagamento,
    COALESCE(( SELECT string_agg(DISTINCT p.pedido_numero, ', '::text) AS string_agg
           FROM rastreio_nf_pedido p
          WHERE p.chave_movestq = COALESCE(t.chave_movestq, m.chave_movestq) AND p.codigo_empresa_filial = '1.01'::text), t.pedido_titulo) AS alvo_pedido,
    CURRENT_DATE - n.data_emissao AS dias_desde_emissao,
    COALESCE(t.vinculo,
        CASE
            WHEN m.chave_movestq IS NOT NULL THEN 'lancamento_sem_titulo'::text
            ELSE NULL::text
        END) AS alvo_vinculo,
    COALESCE(t.doc_numero, m.numero) AS alvo_doc_numero,
    t.cnpj AS alvo_cnpj
   FROM nota n
     LEFT JOIN evento ev ON ev.chave_acesso = n.chave_acesso
     LEFT JOIN vinculo t ON t.chave_acesso = n.chave_acesso
     LEFT JOIN mov_sem_titulo m ON m.chave_acesso = n.chave_acesso AND t.chave_acesso IS NULL
;

comment on view public.v_nfse_recebida is
  'NFSE-1.2 (PLANO-NFSE.md): 1 linha por NFS-e do ADN com a P&F tomadora. situacao_fisco = o que o FISCO diz '
  '(eventos do ADN); situacao_alvo = o que o ALVO tem (fin_parcelas_pagar, regra da NFSE-0.6; NFSE-1.2-B: também '
  'o título do mesmo CNPJ cujo número a nota cita, com o mesmo valor; NFSE-1.18: também o título de outra filial '
  'do prestador com o mesmo número, ou com o número sem o prefixo do ano, sempre com o mesmo valor — alvo_vinculo '
  'diz qual e alvo_cnpj o CNPJ do título; NFSE-1.19-A: também o título do mesmo cadastro do fornecedor no Alvo '
  '— mesmo código de entidade — com outro CPF/CNPJ, mesmo número e mesmo valor; NFSE-1.19-B1: sem título por nenhuma regra, situacao_alvo = lancada_sem_titulo '
  'quando o espelho de lançamentos (rastreio_nf, status ok) tem o MovEstq do mesmo cadastro, número e valor — '
  'alvo_vinculo = lancamento_sem_titulo). Lida só pelas RPCs nfse_recebidas_listar / nfse_recebida_detalhe / '
  'nfse_recebida_xml e pelos relatórios.';

-- As 3 funções que contam "lançada" passam a incluir lancada_sem_titulo
do $$
declare
  v_fn   text[] := array['public.nfse_recebidas_listar(date,date,text,text[],text[],text,integer,integer)',
              'public.nfse_relatorio_etapas(date,date)',
              'public.nfse_relatorio_questor(date,date)'];
  v_qtd  int[]  := array[2, 1, 1];      -- ocorrências esperadas do trecho em cada função
  v_md5  text[] := array['ef1f6fc8b71aecd9c9fab982d5d2e5a9', '4e6357cf244e5d2c2045bcfe52fc0c37', 'dbf07c204cf90c76f09e9eec129a59c1'];
  v_de   text := $t$in ('lancada_nfse', 'lancada_outra_especie')$t$;
  v_para text := $t$in ('lancada_nfse', 'lancada_outra_especie', 'lancada_sem_titulo')$t$;
  d text;
  n int;
begin
  for k in 1 .. array_length(v_fn, 1) loop
    d := pg_get_functiondef(v_fn[k]::regprocedure);
    if md5(d) <> v_md5[k] then
      raise exception '% mudou desde a leitura de 30/11 (md5 %) — conferir antes de aplicar', v_fn[k], md5(d);
    end if;
    n := (length(d) - length(replace(d, v_de, ''))) / length(v_de);
    if n <> v_qtd[k] then
      raise exception '% tem % ocorrência(s) do trecho, esperado %', v_fn[k], n, v_qtd[k];
    end if;
    execute replace(d, v_de, v_para);   -- CREATE OR REPLACE da própria definição: dono, SECURITY DEFINER e ACL mantidos
  end loop;
end $$;
