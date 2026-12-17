-- =====================================================================
-- NFSE-1.23 — verificação (só leitura). Rodar no SQL editor ou pelo MCP, bloco a bloco.
-- Detalhe do lançamento (itens, rateio classe × CC, cabeçalho extra) gravado pelo B2 da Edge
-- sync-parcelas-pagar-cron v11.1 em rastreio_nf / rastreio_nf_item / rastreio_nf_rateio.
-- =====================================================================

-- 1) Execuções recentes: carimbo da Edge, erros e a linha "detalhe: itens · rateios · releitura".
select started_at, duracao_ms, total_erros, observacao
from public.sync_runs
where job_type = 'parcelas_pagar' and started_at > now() - interval '2 hours'
order by started_at desc;

-- 2) Andamento da releitura (status ok sem detalhe). Ritmo esperado: até 20 por execução,
--    ~13 execuções por hora (a porta não chama na janela ocupada) ≈ 260 por hora.
select count(*) filter (where detalhe_em is null)     as sem_detalhe,
       count(*) filter (where detalhe_em is not null) as com_detalhe,
       min(chave_movestq) filter (where detalhe_em is not null) as menor_chave_com_detalhe
from public.rastreio_nf
where codigo_empresa_filial = '1.01' and status = 'ok';

-- 3) Falhas do B2 desde o deploy (rastreio_tentativa). Antes: 23231 e 22798 ("Load sem Chave
--    correspondente"), já em espera. Erro novo com "rastreio_nf_item"/"rastreio_nf_rateio"/"detalhe_em"
--    no texto = defeito da v11.
select etapa, chave, tentativas, proxima_em, ultimo_erro, atualizado_em
from public.rastreio_tentativa
where etapa = 'B2' and atualizado_em > '2026-12-17 12:55:00+00'
order by atualizado_em desc;

-- 4) Piloto: NF 800 da Conexão Aduanas (MovEstq 23301).
--    Esperado: classe 11.08, CC 00010.00002.00007.00002, R$ 1.621; item 002.006, natureza 2.933.
select n.chave_movestq, n.numero, n.nome_entidade, n.valor_documento, n.codigo_cond_pag, n.codigo_tipo_pag_rec,
       n.codigo_usuario, n.qtd_anexos, n.detalhe_em,
       i.codigo_produto, i.nome_produto, i.codigo_nat_operacao, i.codigo_tribut_a, i.codigo_tribut_b,
       i.config_pis, i.config_cofins, i.valor_produto,
       r.codigo_classe, r.codigo_centro_ctrl, r.percentual, r.valor
from public.rastreio_nf n
left join public.rastreio_nf_item   i using (codigo_empresa_filial, chave_movestq)
left join public.rastreio_nf_rateio r using (codigo_empresa_filial, chave_movestq)
where n.codigo_empresa_filial = '1.01' and n.chave_movestq = 23301;

-- 5) Fechamento: soma dos itens = valor da mercadoria; soma do rateio = soma das classes.
--    Diferença pequena só em NFS-e com retenção (valor_documento líquido) — por isso compara com
--    valor_mercadoria. Esperado: poucas linhas, cada uma explicável.
with it as (select chave_movestq, sum(valor_produto) s from public.rastreio_nf_item
            where codigo_empresa_filial = '1.01' group by 1),
     ra as (select chave_movestq, sum(valor) s_cc,
                   sum(valor_classe) filter (where ordem_rateio <= 1) s_classe
            from public.rastreio_nf_rateio where codigo_empresa_filial = '1.01' group by 1)
select n.chave_movestq, n.especie, n.nome_entidade, n.valor_documento, n.valor_mercadoria,
       it.s as soma_itens, ra.s_classe as soma_classes, ra.s_cc as soma_rateio
from public.rastreio_nf n
join it using (chave_movestq)
left join ra using (chave_movestq)
where n.codigo_empresa_filial = '1.01' and n.detalhe_em is not null
  and (abs(coalesce(it.s, 0) - coalesce(n.valor_mercadoria, 0)) > 0.05
       or (ra.s_cc is not null and abs(ra.s_cc - ra.s_classe) > 0.05))
order by n.chave_movestq desc
limit 50;

-- 6) Comparação com o espelho antigo de despesas (desp_realizado_rateio, até MovEstq 20884, parado desde
--    06/10/2026): mesma linha (chave, ordem da classe, ordem do rateio) deve ter a mesma classe, CC,
--    valor e percentual. Só faz sentido depois que a releitura passar abaixo da chave 20884.
--    Esperado: 0 divergências (ou divergência explicável por lançamento alterado no Alvo depois de 06/10).
with amostra as (
  select chave_movestq from public.rastreio_nf
  where codigo_empresa_filial = '1.01' and status = 'ok' and detalhe_em is not null
    and chave_movestq in (select chave_movestq from public.desp_realizado_rateio where codigo_empresa_filial = '1.01')
  order by chave_movestq desc limit 50
),
novo as (select r.chave_movestq, r.ordem_classe, r.ordem_rateio, r.codigo_classe, r.codigo_centro_ctrl, r.valor, r.percentual
         from public.rastreio_nf_rateio r join amostra using (chave_movestq)
         where r.codigo_empresa_filial = '1.01' and r.ordem_rateio > 0),
velho as (select d.chave_movestq, d.ordem_classe, d.ordem_rateio, d.codigo_classe, d.codigo_centro_ctrl,
                 d.valor_brl as valor, d.percentual
          from public.desp_realizado_rateio d join amostra using (chave_movestq)
          where d.codigo_empresa_filial = '1.01')
select coalesce(n.chave_movestq, v.chave_movestq) as chave, coalesce(n.ordem_classe, v.ordem_classe) as oc,
       coalesce(n.ordem_rateio, v.ordem_rateio) as orat,
       v.codigo_classe as classe_velho, n.codigo_classe as classe_novo,
       v.codigo_centro_ctrl as cc_velho, n.codigo_centro_ctrl as cc_novo,
       v.valor as valor_velho, n.valor as valor_novo, v.percentual as pct_velho, n.percentual as pct_novo
from novo n
full join velho v using (chave_movestq, ordem_classe, ordem_rateio)
where n.chave_movestq is null or v.chave_movestq is null
   or n.codigo_classe is distinct from v.codigo_classe
   or n.codigo_centro_ctrl is distinct from v.codigo_centro_ctrl
   or abs(coalesce(n.valor, 0) - coalesce(v.valor, 0)) > 0.01
   or abs(coalesce(n.percentual, 0) - coalesce(v.percentual, 0)) > 0.001
order by 1 desc, 2, 3;

-- 6b) Tamanho da amostra efetiva do bloco 6 (deve ser 50 chaves e centenas de linhas comparadas).
select count(distinct r.chave_movestq) as chaves, count(*) as linhas
from public.rastreio_nf_rateio r
where r.codigo_empresa_filial = '1.01' and r.ordem_rateio > 0
  and r.chave_movestq in (select chave_movestq from public.rastreio_nf
                          where codigo_empresa_filial = '1.01' and status = 'ok' and detalhe_em is not null
                            and chave_movestq in (select chave_movestq from public.desp_realizado_rateio
                                                  where codigo_empresa_filial = '1.01')
                          order by chave_movestq desc limit 50);

-- 7) Segurança das tabelas novas: RLS ligada, sem anon, só leitura para authenticated.
select c.relname, c.relrowsecurity, c.relacl::text
from pg_class c join pg_namespace s on s.oid = c.relnamespace
where s.nspname = 'public' and c.relname in ('rastreio_nf_item', 'rastreio_nf_rateio');

-- 8) Porta do job 34 (parte C): md5 esperado 31803334b080f45b31e6038cd105a1f2, sem EXECUTE para anon/authenticated.
select md5(pg_get_functiondef('public.call_sync_parcelas_pagar_nf_cron(text)'::regprocedure)) as md5,
       has_function_privilege('anon', 'public.call_sync_parcelas_pagar_nf_cron(text)', 'execute') as anon,
       has_function_privilege('authenticated', 'public.call_sync_parcelas_pagar_nf_cron(text)', 'execute') as authenticated;
