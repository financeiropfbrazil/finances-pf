-- NFSE-B3 — AJUSTE 1 (29/12/2026): NF-e lançada no Alvo com espécie NFS-e também liga o boleto à parcela.
-- Só troca a função boleto_parcela_atualizar() (permissões e agendamento continuam) e roda uma vez.
-- Esperado: ligados 108, conferir 12, sem_docfin 1.
create or replace function public.boleto_parcela_atualizar()
returns jsonb
language plpgsql set search_path to 'public'
as $fn$
declare
  v_mudou integer; v_saiu integer;
begin
  if exists (select 1 from public.sync_settings where job_name = 'boleto-parcela' and not enabled) then
    return jsonb_build_object('pausado', true);
  end if;
  perform pg_advisory_xact_lock(hashtext('boleto_parcela_atualizar'));

  create temp table _bp on commit drop as
  with ativo as (
    select b.anexo_id, b.linha_digitavel, b.origem, b.chave_acesso, b.valor, b.vencimento, b.numero_documento, x.enviado_em
      from public.boleto_leitura b
      join (select id, enviado_em from public.nfe_anexo  where tipo = 'boleto' and removido_em is null and substituido_em is null
            union all
            select id, enviado_em from public.nfse_anexo where tipo = 'boleto' and removido_em is null and substituido_em is null) x
        on x.id = b.anexo_id
  ), nota as materialized (
    select distinct a.origem, a.chave_acesso, v.alvo_cnpj as cnpj, ltrim(v.alvo_doc_numero, '0') as num
      from ativo a join public.v_nfse_recebida v on v.chave_acesso = a.chave_acesso
     where a.origem = 'nfse' and v.alvo_doc_numero is not null
    union all
    select distinct a.origem, a.chave_acesso, regexp_replace(c.emitente_cnpj, '\D', '', 'g'), ltrim(substr(a.chave_acesso, 26, 9), '0')
      from ativo a join public.compras_nfe c on c.chave_acesso = a.chave_acesso
     where a.origem = 'nfe'
  ), titulo as materialized (
    select n.chave_acesso, n.num, f.codigo_empresa_filial, f.chave_docfin, f.sequencia::integer as sequencia, f.parcial::integer as parcial,
           f.valor_original, f.valor_bruto, f.data_vencimento,
           (regexp_match(f.numero, '/\s*0*(\d+)\s*-\s*0*(\d+)'))[1]::integer as parcela_n,
           (regexp_match(f.numero, '/\s*0*(\d+)\s*-\s*0*(\d+)'))[2]::integer as parcela_total
      from nota n
      join public.fin_parcelas_pagar f
        on ltrim(f.doc_numero, '0') = n.num
       and case when n.origem = 'nfse' then f.cpf_cnpj_entidade = n.cnpj
                -- NF-e lançada no Alvo com espécie NFS-e acontece: só vale se não houver título de outra espécie com o mesmo número.
                else left(f.cpf_cnpj_entidade, 8) = left(n.cnpj, 8)
                     and (f.especie is distinct from 'NFS-e'
                          or not exists (select 1 from public.fin_parcelas_pagar g
                                          where ltrim(g.doc_numero, '0') = n.num and left(g.cpf_cnpj_entidade, 8) = left(n.cnpj, 8)
                                            and g.especie not in ('NFS-e', 'PC') and g.ausente_no_alvo_em is null
                                            and coalesce(g.projecao, 'Não') <> 'Sim')) end
     where f.ausente_no_alvo_em is null and coalesce(f.projecao, 'Não') <> 'Sim' and f.especie is distinct from 'PC'
  ), par as (
    -- Pares boleto × parcela com o MESMO valor.
    select a.anexo_id, a.linha_digitavel, t.codigo_empresa_filial, t.chave_docfin, t.sequencia, t.parcial,
           t.data_vencimento = a.vencimento as mesma_data,
           abs(t.valor_original - a.valor) > 0.01 as pelo_bruto,
           imp.n as impressa, imp.n = t.parcela_n and coalesce(imp.total, t.parcela_total) = t.parcela_total as mesma_impressa,
           (length(t.num) >= 3 and coalesce(a.numero_documento, '') ~ ('(^|[^0-9])0*' || t.num || '([^0-9]|$)'))
             or abs(t.data_vencimento - a.vencimento) <= 5 as indicio
      from ativo a
      join titulo t on t.chave_acesso = a.chave_acesso
                   and (abs(t.valor_original - a.valor) <= 0.01 or abs(t.valor_bruto - a.valor) <= 0.01)
      left join lateral (
        select m[1]::integer as n, nullif(m[2], '')::integer as total
          from regexp_match(coalesce(a.numero_documento, ''), '(?:^|[^0-9])0*' || t.num || '\s*[/.\-]\s*0*(\d{1,2})(?:\s*[/.\-]\s*0*(\d{1,2}))?\s*$') m
      ) imp on t.num ~ '^[0-9]+$'
  ), conta as (
    select p.*, count(*) over w as n_valor,
           count(*) filter (where p.mesma_data) over w as n_data,
           count(*) filter (where p.mesma_impressa) over w as n_impressa
      from par p window w as (partition by p.anexo_id, p.linha_digitavel)
  ), escolha as (
    select c.*, case when c.mesma_data then 'valor_vencimento' when c.mesma_impressa then 'parcela_impressa' else 'parcela_unica' end as regra
      from conta c
     where (c.mesma_data and c.n_data = 1 and (c.n_impressa = 0 or c.mesma_impressa))   -- a parcela impressa não pode contradizer
        or (c.n_data = 0 and c.mesma_impressa and c.n_impressa = 1)
        or (c.n_data = 0 and c.n_impressa = 0 and c.n_valor = 1 and c.indicio)
  ), junto as (
    select a.*, e.regra, e.codigo_empresa_filial, e.chave_docfin, e.sequencia, e.parcial, e.pelo_bruto, e.mesma_data,
           row_number() over (partition by a.chave_acesso, a.linha_digitavel order by a.enviado_em desc, a.anexo_id) as copia,
           (select count(*) from titulo t where t.chave_acesso = a.chave_acesso) as qtd_parcelas,
           (select count(*) < max(t.parcela_total) from titulo t where t.chave_acesso = a.chave_acesso and coalesce(t.parcial, 0) = 0) as falta_parcela,
           (select max(c.n_valor) from conta c where c.anexo_id = a.anexo_id and c.linha_digitavel = a.linha_digitavel) as n_valor
      from ativo a
      left join escolha e on e.anexo_id = a.anexo_id and e.linha_digitavel = a.linha_digitavel
  ), disputa as (
    select j.*,
           (select count(distinct k.linha_digitavel) from junto k where k.copia = 1 and k.chave_docfin = j.chave_docfin
               and k.codigo_empresa_filial = j.codigo_empresa_filial and k.sequencia = j.sequencia and k.parcial is not distinct from j.parcial) as linhas_na_parcela,
           (select count(distinct k.chave_acesso) from junto k where k.linha_digitavel = j.linha_digitavel) as notas_da_linha,
           (select count(distinct k.chave_acesso) from junto k where k.linha_digitavel = j.linha_digitavel and k.regra = 'valor_vencimento') as notas_exatas
      from junto j
  ), final as (
    select d.*, case
        when d.copia > 1 then 'mesmo boleto anexado duas vezes na nota'
        when d.qtd_parcelas = 0 then 'nota ainda sem título no contas a pagar'
        when d.notas_da_linha > 1 and not (d.regra is not distinct from 'valor_vencimento' and d.notas_exatas = 1) then 'mesma linha digitável em mais de uma nota'
        when d.linhas_na_parcela > 1 then 'dois boletos diferentes para a mesma parcela'
        when d.regra is not null then null
        when d.n_valor is null and d.falta_parcela then 'a parcela ainda não chegou ao Hub'
        when d.n_valor is null then 'valor do boleto diferente do das parcelas'
        when d.n_valor = 1 then 'valor igual, mas a data não bate e o boleto não cita a nota'
        else 'mais de uma parcela com esse valor' end as motivo
      from disputa d
  )
  select f.anexo_id, f.linha_digitavel, f.origem, f.chave_acesso,
         case when f.motivo is null then 'ligado' when f.qtd_parcelas = 0 and f.copia = 1 then 'sem_docfin' else 'conferir' end as situacao,
         case when f.motivo is null then f.regra end as regra, f.motivo,
         case when f.motivo is null then f.codigo_empresa_filial end as codigo_empresa_filial,
         case when f.motivo is null then f.chave_docfin end as chave_docfin,
         case when f.motivo is null then f.sequencia end as sequencia,
         case when f.motivo is null then coalesce(f.parcial, 0) end as parcial,
         case when f.motivo is null then f.pelo_bruto end as valor_pelo_bruto,
         case when f.motivo is null then not f.mesma_data end as vencimento_diverge
    from final f;

  delete from public.boleto_parcela b
   where not exists (select 1 from _bp n where n.anexo_id = b.anexo_id and n.linha_digitavel = b.linha_digitavel);
  get diagnostics v_saiu = row_count;

  -- Quem muda de parcela solta a antiga primeiro, para o índice único não acusar uma troca entre dois boletos.
  update public.boleto_parcela b
     set situacao = 'conferir', regra = null, chave_docfin = null, motivo = 'em atualização'
    from _bp n
   where n.anexo_id = b.anexo_id and n.linha_digitavel = b.linha_digitavel and b.situacao = 'ligado'
     and (b.codigo_empresa_filial, b.chave_docfin, b.sequencia, b.parcial)
         is distinct from (n.codigo_empresa_filial, n.chave_docfin, n.sequencia, n.parcial);

  insert into public.boleto_parcela as b (anexo_id, linha_digitavel, origem, chave_acesso, situacao, regra, motivo, codigo_empresa_filial,
                                          chave_docfin, sequencia, parcial, valor_pelo_bruto, vencimento_diverge, ligado_em)
  select n.*, case when n.situacao = 'ligado' then now() end from _bp n
  on conflict (anexo_id, linha_digitavel) do update
     set situacao = excluded.situacao, regra = excluded.regra, motivo = excluded.motivo,
         codigo_empresa_filial = excluded.codigo_empresa_filial, chave_docfin = excluded.chave_docfin, sequencia = excluded.sequencia,
         parcial = excluded.parcial, valor_pelo_bruto = excluded.valor_pelo_bruto, vencimento_diverge = excluded.vencimento_diverge,
         ligado_em = case when b.chave_docfin is not distinct from excluded.chave_docfin then coalesce(b.ligado_em, excluded.ligado_em) else excluded.ligado_em end,
         atualizado_em = now()
   where (b.situacao, b.regra, b.motivo, b.codigo_empresa_filial, b.chave_docfin, b.sequencia, b.parcial, b.valor_pelo_bruto, b.vencimento_diverge)
         is distinct from
         (excluded.situacao, excluded.regra, excluded.motivo, excluded.codigo_empresa_filial, excluded.chave_docfin, excluded.sequencia,
          excluded.parcial, excluded.valor_pelo_bruto, excluded.vencimento_diverge);
  get diagnostics v_mudou = row_count;
  drop table _bp;

  return (select jsonb_build_object('mudaram', v_mudou, 'sairam', v_saiu, 'ligados', count(*) filter (where situacao = 'ligado'),
                                    'conferir', count(*) filter (where situacao = 'conferir'), 'sem_docfin', count(*) filter (where situacao = 'sem_docfin'))
            from public.boleto_parcela);
end;
$fn$;

select public.boleto_parcela_atualizar() as resultado;
