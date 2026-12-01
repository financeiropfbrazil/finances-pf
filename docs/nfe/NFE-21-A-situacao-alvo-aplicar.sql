-- =====================================================================
-- NFE-21-A — A cópia das NF-e para o Balancete passa a levar a situação no Alvo (a mesma da tela)
-- Projeto: hbtggrbauguukewiknew. Pedido do Pedro (01/12/2026): o Klaus não conseguiu montar a análise das NF-e de
--   novembro — "o campo do Hub que deveria dizer 'lançada' marca todas as NF-e como pendentes" — "Investigue" →
--   "sim, pode preparar a correção".
-- Causa: a janela exportar-notas-recebidas-balancete (NFE-21) manda compras_nfe.status_lancamento, que só muda com o
--   vínculo feito à mão no Hub (set–nov: 1 de 511). A coluna "No Alvo" da tela é calculada na hora por
--   compras_nfe_no_alvo (5 fontes: chave no espelho do Alvo, contas a pagar, NF ligada a pedido, despesas,
--   intercompany) + a regra da lista (sem dado do Alvo / sem como saber / não encontrada) — e isso nunca ia ao Balancete.
-- O que muda (só leitura; a entrada da Riosoft, receber-nfe, não é tocada):
--   (1) nfe_no_alvo_base(de, ate): o corpo de compras_nfe_no_alvo, sem a trava de usuário — só a service role
--       executa. compras_nfe_no_alvo passa a ser a trava + essa base (mesmo resultado, conferido no ensaio): a regra
--       fica num lugar só para a tela, o Excel (nfe_relatorio_etapas) e a cópia.
--   (2) nfe_situacao_alvo_export(de, ate): por NF-e, a situação no Alvo com a mesma regra da tela
--       (situacaoAlvoDaNota em src/components/nfe/nfeLista.ts e "faturavel" de nfe_relatorio_etapas):
--       lancada · sem_dado_alvo · sem_como_saber · nao_encontrada, com fonte, MovEstq e data de entrada.
--       Só a service role executa (a Edge da janela, v2).
-- Rollback: NFE-21-A-situacao-alvo-rollback.sql (depois de publicar de novo a Edge v1, se a v2 já estiver no ar).
-- =====================================================================
begin;

do $$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if (select md5(prosrc) from pg_proc where oid = 'public.compras_nfe_no_alvo(date,date)'::regprocedure)
     is distinct from '3de4b0f74c8219ef7528718e3dd7b816' then
    raise exception 'O corpo de compras_nfe_no_alvo mudou desde 01/12/2026 — conferir antes de aplicar';
  end if;
  if to_regprocedure('public.nfe_no_alvo_base(date,date)') is not null
     or to_regprocedure('public.nfe_situacao_alvo_export(date,date)') is not null then
    raise exception 'Funções da NFE-21-A já existem — conferir antes de aplicar';
  end if;
end $$;

-- (1) A regra "achada no Alvo", num lugar só (corpo de compras_nfe_no_alvo de 01/12/2026, sem a trava de usuário).
create function public.nfe_no_alvo_base(p_de date, p_ate date)
returns table(nfe_id uuid, chave_movestq bigint, data_entrada date, fonte text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  -- NFE-21-A (PLANO-NFE.md): sem trava de usuário — só a service role e as funções com trava (compras_nfe_no_alvo)
  -- chamam. Qualquer mudança na regra "achada no Alvo" é aqui, e vale para a tela, o Excel e a cópia ao Balancete.
  return query
  with nf as (
    select c.id,
           ltrim(c.numero, '0') as num,
           regexp_replace(coalesce(c.emitente_cnpj, ''), '\D', '', 'g') as cnpj,
           regexp_replace(coalesce(c.chave_acesso, ''), '\D', '', 'g') as chave
    from public.compras_nfe c
    where c.data_emissao between p_de and p_ate
  ),
  ent as (
    select distinct f.codigo_entidade, regexp_replace(f.cpf_cnpj_entidade, '\D', '', 'g') as cnpj
    from public.fin_parcelas_pagar f
    where f.cpf_cnpj_entidade is not null
  ),
  achado as (
    select nf.id, 1 as prio, 'Alvo (chave de acesso)'::text as fonte, r.chave_movestq, r.data_entrada
    from nf
    join public.rastreio_nf r
      on length(nf.chave) = 44
     and regexp_replace(coalesce(r.chave_acesso_nfe, ''), '\D', '', 'g') = nf.chave
    where r.codigo_empresa_filial = '1.01' and coalesce(r.status, 'ok') <> 'nao_encontrada'
    union all
    select nf.id, 2, 'Contas a pagar do Alvo', f.chave_movestq, f.data_entrada
    from nf
    join public.fin_parcelas_pagar f
      on ltrim(f.doc_numero, '0') = nf.num
     and regexp_replace(f.cpf_cnpj_entidade, '\D', '', 'g') = nf.cnpj
    where f.origem = 'Estoque' and f.projecao = 'Não' and f.ausente_no_alvo_em is null
    union all
    select nf.id, 3, 'Alvo (NF ligada a pedido)', r.chave_movestq, r.data_entrada
    from nf
    join ent e on e.cnpj = nf.cnpj
    join public.rastreio_nf r
      on r.codigo_entidade = e.codigo_entidade
     and ltrim(r.numero, '0') = nf.num
    where r.codigo_empresa_filial = '1.01' and coalesce(r.status, 'ok') <> 'nao_encontrada'
      -- NFE-20: só documento fiscal (laudo, RM e ajuste do Alvo têm numeração própria)
      and r.operacao is distinct from 'Saída'
      and upper(coalesce(r.especie, '')) in ('NF-E', 'NFS-E', 'CT-E', 'DIV', 'FAT', 'NF3E', 'NF3-E', 'NFCOM')
    union all
    select nf.id, 4, 'Despesas (espelho)', d.chave_movestq, d.data_movimento
    from nf
    join public.desp_realizado_doc d
      on ltrim(d.numero, '0') = nf.num
     and regexp_replace(d.cpf_cnpj_entidade, '\D', '', 'g') = nf.cnpj
    where d.operacao is distinct from 'Saída'
    union all
    select nf.id, 5, 'Intercompany (espelho)', i.chave_movestq, i.data_entrada
    from nf
    join public.intercompany_movestq_cache i
      on ltrim(i.numero, '0') = nf.num
     and regexp_replace(i.cpf_cnpj_entidade, '\D', '', 'g') = nf.cnpj
  )
  select distinct on (a.id) a.id, a.chave_movestq, a.data_entrada, a.fonte
  from achado a
  order by a.id, a.prio, a.data_entrada desc nulls last;
end;
$function$;

comment on function public.nfe_no_alvo_base(date, date) is
  'NFE-21-A (PLANO-NFE.md): regra "NF-e achada no Alvo" (5 fontes), sem trava de usuário. Só service role e '
  'compras_nfe_no_alvo (com trava) chamam.';
revoke all on function public.nfe_no_alvo_base(date, date) from public;
revoke all on function public.nfe_no_alvo_base(date, date) from anon;
revoke all on function public.nfe_no_alvo_base(date, date) from authenticated;
grant execute on function public.nfe_no_alvo_base(date, date) to service_role;

-- A função da tela: a mesma trava, a regra vem da base (create or replace mantém dono e ACL).
create or replace function public.compras_nfe_no_alvo(p_de date, p_ate date)
returns table(nfe_id uuid, chave_movestq bigint, data_entrada date, fonte text)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
#variable_conflict use_column
begin
  -- NFE-0: gate RBAC (compras.nfe.access, papel Analista Fiscal). Antes: chave legada 'compras', que ninguém tinha.
  if not public.nfe_pode_acessar() then
    raise exception 'Sem permissão para Notas Fiscais' using errcode = '42501';
  end if;
  -- NFE-21-A: a regra está em nfe_no_alvo_base (a mesma da cópia ao Balancete).
  return query select b.nfe_id, b.chave_movestq, b.data_entrada, b.fonte from public.nfe_no_alvo_base(p_de, p_ate) b;
end;
$function$;

-- (2) A situação no Alvo de cada NF-e, com a regra da lista da tela (NFE-8).
create function public.nfe_situacao_alvo_export(p_de date, p_ate date)
returns table(nfe_id uuid, situacao text, fonte text, chave_movestq bigint, data_entrada date, faturavel boolean,
              espelho_desde date)
language sql
stable
security definer
set search_path to 'public'
as $function$
  -- NFE-21-A (PLANO-NFE.md). Só a Edge exportar-notas-recebidas-balancete chama (service role). Só leitura.
  --   lancada        → achada no Alvo (nfe_no_alvo_base, as 5 fontes da tela);
  --   sem_dado_alvo  → emitida antes do começo do espelho do contas a pagar (não dá para saber);
  --   sem_como_saber → sem CFOP de venda e não achada (remessa, retorno, bonificação: lançada sem título nem pedido
  --                    nunca aparece no espelho);
  --   nao_encontrada → nota com venda que o Alvo ainda não tem (o atraso de verdade).
  with lim as (
    select min(f.data_vencimento) as desde from public.fin_parcelas_pagar f
  ), nf as (
    select c.id, c.data_emissao,
           (jsonb_typeof(c.dados_extraidos->'itens') <> 'array' or jsonb_array_length(c.dados_extraidos->'itens') = 0
            or exists (select 1 from jsonb_array_elements(c.dados_extraidos->'itens') i
                        where coalesce(i->>'cfop', '') ~ '^[567](1[0-2][0-9]|40[0-9]|551|92[29]|933)$')) as faturavel
      from public.compras_nfe c
     where c.data_emissao between p_de and p_ate
  ), a as (
    select * from public.nfe_no_alvo_base(p_de, p_ate)
  )
  select nf.id,
         case when a.nfe_id is not null then 'lancada'
              when lim.desde is not null and nf.data_emissao < lim.desde then 'sem_dado_alvo'
              when not coalesce(nf.faturavel, true) then 'sem_como_saber'
              else 'nao_encontrada' end,
         a.fonte, a.chave_movestq, a.data_entrada, coalesce(nf.faturavel, true), lim.desde
    from nf cross join lim
    left join a on a.nfe_id = nf.id
$function$;

comment on function public.nfe_situacao_alvo_export(date, date) is
  'NFE-21-A (PLANO-NFE.md): situação no Alvo de cada NF-e com a regra da tela (lancada, sem_dado_alvo, '
  'sem_como_saber, nao_encontrada). Só para a Edge exportar-notas-recebidas-balancete (service role). Só leitura.';
revoke all on function public.nfe_situacao_alvo_export(date, date) from public;
revoke all on function public.nfe_situacao_alvo_export(date, date) from anon;
revoke all on function public.nfe_situacao_alvo_export(date, date) from authenticated;
grant execute on function public.nfe_situacao_alvo_export(date, date) to service_role;

commit;
