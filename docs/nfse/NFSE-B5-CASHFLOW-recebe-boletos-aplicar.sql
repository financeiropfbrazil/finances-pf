-- =====================================================================
-- RODAR NO CASHFLOW P&F BR (vlapuzuwimxgufgwfxws)
-- Recebe do Financial Hub a linha digitável dos boletos, parcela por parcela.
-- NÃO ALTERA nenhuma tabela que já existe: cnab_boletos, cnab_remessas e alvo_parcelas são só lidas.
--
-- Como funciona: a cada 5 min, hub_boletos_ciclo() guarda a resposta da busca anterior e faz uma nova. A lista vem inteira.
-- Cada boleto é conferido DE NOVO aqui, com a cópia do Alvo do Cashflow: parcela existe, está em aberto, em reais, com o
-- mesmo valor; o valor dentro do código de barras confere; não está em remessa; e ninguém informou outro código à mão.
-- O que passa fica em hub_boletos com situacao = 'valido'. A tela usa v_hub_boletos_validos, que só mostra o que foi
-- confirmado nas últimas 2 horas e ainda não venceu: se o Hub parar, as linhas somem sozinhas em vez de ficarem velhas.
-- Desligar: update public.hub_boletos_config set ligado = false;
-- =====================================================================
do $guarda$
begin
  if to_regclass('public.alvo_parcelas') is null or to_regclass('public.cnab_boletos') is null then
    raise exception 'Este arquivo é do Cashflow P&F BR. Confira o projeto.';
  end if;
  if to_regclass('public.hub_boletos') is not null then
    raise exception 'hub_boletos já existe: este arquivo já foi rodado.';
  end if;
end $guarda$;

create table public.hub_boletos (
  org                text        not null default 'pef',
  filial             text        not null,
  chave_docfin       bigint      not null,
  sequencia          integer     not null,
  parcial            integer     not null default 0,
  parcela_id         text,
  situacao           text        not null check (situacao in ('valido', 'recusado', 'retirado')),
  motivo             text,
  numero             text,
  fornecedor         text,
  fornecedor_doc     text,
  valor              numeric(15, 2) not null,
  vencimento_boleto  date        not null,
  vencimento_alvo    date,
  vencimento_diverge boolean     not null default false,
  linha              text        not null check (linha ~ '^\d{47,48}$'),
  codigo_barras      text        not null check (codigo_barras ~ '^\d{44}$'),
  recebido_em        timestamptz not null default now(),
  confirmado_em      timestamptz not null default now(),
  mudou_em           timestamptz not null default now(),
  primary key (org, filial, chave_docfin, sequencia, parcial)
);
create unique index hub_boletos_codigo_uq  on public.hub_boletos (org, codigo_barras) where situacao = 'valido';
create unique index hub_boletos_parcela_uq on public.hub_boletos (org, parcela_id)    where situacao = 'valido';
comment on table public.hub_boletos is
  'Linha digitável por parcela, recebida do Financial Hub e conferida aqui com a cópia do Alvo. Escrita só por hub_boletos_ciclo().';

create table public.hub_boletos_config (
  id     boolean primary key default true check (id),
  ligado boolean not null default true,
  url    text    not null
);
insert into public.hub_boletos_config (url)
values ('https://hbtggrbauguukewiknew.supabase.co/functions/v1/exportar-boletos-cashflow');

create table public.hub_boletos_execucoes (
  id            bigint generated always as identity primary key,
  pedido_id     bigint,
  enviado_em    timestamptz not null default now(),
  respondido_em timestamptz,
  ok            boolean,
  http          integer,
  resumo        jsonb,
  erro          text
);
create index hub_boletos_execucoes_abertas_idx on public.hub_boletos_execucoes (id) where respondido_em is null;

alter table public.hub_boletos           enable row level security;
alter table public.hub_boletos_config    enable row level security;
alter table public.hub_boletos_execucoes enable row level security;
revoke all on public.hub_boletos, public.hub_boletos_config, public.hub_boletos_execucoes from anon, authenticated;
grant select on public.hub_boletos, public.hub_boletos_execucoes to authenticated;
create policy "usuarios do hub" on public.hub_boletos           for select to authenticated using ((select public.is_app_user()));
create policy "usuarios do hub" on public.hub_boletos_execucoes for select to authenticated using ((select public.is_app_user()));

-- Confere e guarda a lista recebida (inteira).
create function public.hub_boletos_aplicar(p jsonb)
returns jsonb
language plpgsql set search_path to ''
as $fn$
declare
  v_retirados integer;
begin
  if (p->>'ok') is distinct from 'true' or jsonb_typeof(p->'boletos') is distinct from 'array'
     or jsonb_array_length(p->'boletos') is distinct from (p->>'total')::integer then
    raise exception 'Lista do Hub incompleta ou inválida';
  end if;

  create temp table _hb on commit drop as
  with item as (
    select b->>'filial' as filial, (b->>'chave_docfin')::bigint as chave_docfin, (b->>'sequencia')::integer as sequencia,
           coalesce((b->>'parcial')::integer, 0) as parcial, b->>'numero' as numero, b->>'fornecedor' as fornecedor,
           b->>'fornecedor_doc' as fornecedor_doc, (b->>'valor')::numeric(15, 2) as valor,
           (b->>'vencimento_boleto')::date as vencimento_boleto, (b->>'vencimento_alvo')::date as vencimento_alvo,
           coalesce((b->>'vencimento_diverge')::boolean, true) as vencimento_diverge, b->>'linha' as linha, b->>'codigo_barras' as codigo_barras,
           count(*) over (partition by b->>'codigo_barras') as vezes
      from jsonb_array_elements(p->'boletos') b
  )
  select i.*, a.id as parcela_id,
         case
           when a.id is null then 'parcela não encontrada no Cashflow'
           when a.projecao or a.situacao not like '02.001%' then 'parcela não está mais em aberto no Alvo'
           when a.moeda is distinct from 'REAL' then 'parcela em outra moeda'
           when round(a.valor_aberto + coalesce((a.valores->>'ValorOutrosAcrescimos')::numeric, 0), 2) is distinct from i.valor
             then 'valor diferente do que está em aberto no Alvo'
           when left(i.codigo_barras, 1) <> '8' and substr(i.codigo_barras, 10, 10)::numeric / 100 <> i.valor
             then 'o código de barras traz outro valor'
           when i.vezes > 1 then 'mesmo código de barras em duas parcelas'
           when exists (select 1 from public.cnab_remessa_itens r where r.org = 'pef' and r.status in ('gerado', 'agendado', 'pago')
                         and (r.parcela_id = a.id or r.codigo_barras = i.codigo_barras)) then 'já está em uma remessa'
           when exists (select 1 from public.cnab_boletos c where c.org = 'pef' and c.parcela_id = a.id and c.codigo_barras <> i.codigo_barras)
             then 'uma pessoa já informou outro código para esta parcela'
           when exists (select 1 from public.cnab_boletos c where c.org = 'pef' and c.parcela_id <> a.id and c.codigo_barras = i.codigo_barras)
             then 'este código já foi informado em outra parcela'
         end as motivo
    from item i
    left join lateral (
      select x.* from public.alvo_parcelas x
       where x.org = 'pef' and x.tipo = 'PAG' and x.empresa = i.filial and x.chave_docfin = i.chave_docfin
         and (x.extras->>'Sequencia')::integer = i.sequencia and coalesce((x.extras->>'Parcial')::integer, 0) = i.parcial
       limit 1) a on true;

  -- Saiu da lista do Hub (pago, trocado, vencido ou em dúvida): deixa de valer.
  update public.hub_boletos h
     set situacao = 'retirado', motivo = 'saiu da lista do Hub', mudou_em = now()
   where h.org = 'pef' and h.situacao <> 'retirado'
     and not exists (select 1 from pg_temp._hb n where n.filial = h.filial and n.chave_docfin = h.chave_docfin
                        and n.sequencia = h.sequencia and n.parcial = h.parcial);
  get diagnostics v_retirados = row_count;

  -- Quem muda de código solta o antigo primeiro (dois boletos podem trocar de parcela entre si).
  update public.hub_boletos h set situacao = 'recusado', motivo = 'em atualização'
    from pg_temp._hb n
   where h.org = 'pef' and n.filial = h.filial and n.chave_docfin = h.chave_docfin and n.sequencia = h.sequencia and n.parcial = h.parcial
     and h.situacao = 'valido' and h.codigo_barras <> n.codigo_barras;

  insert into public.hub_boletos as h (org, filial, chave_docfin, sequencia, parcial, parcela_id, situacao, motivo, numero, fornecedor,
                                       fornecedor_doc, valor, vencimento_boleto, vencimento_alvo, vencimento_diverge, linha, codigo_barras)
  select 'pef', n.filial, n.chave_docfin, n.sequencia, n.parcial, n.parcela_id, case when n.motivo is null then 'valido' else 'recusado' end,
         n.motivo, n.numero, n.fornecedor, n.fornecedor_doc, n.valor, n.vencimento_boleto, n.vencimento_alvo, n.vencimento_diverge, n.linha, n.codigo_barras
    from pg_temp._hb n
   order by (n.motivo is null)          -- recusas primeiro: liberam o código antes de outra parcela usá-lo
  on conflict (org, filial, chave_docfin, sequencia, parcial) do update
     set parcela_id = excluded.parcela_id, situacao = excluded.situacao, motivo = excluded.motivo, numero = excluded.numero,
         fornecedor = excluded.fornecedor, fornecedor_doc = excluded.fornecedor_doc, valor = excluded.valor,
         vencimento_boleto = excluded.vencimento_boleto, vencimento_alvo = excluded.vencimento_alvo,
         vencimento_diverge = excluded.vencimento_diverge, linha = excluded.linha, codigo_barras = excluded.codigo_barras,
         confirmado_em = now(),
         mudou_em = case when (h.situacao, h.motivo, h.codigo_barras, h.valor) is distinct from
                              (excluded.situacao, excluded.motivo, excluded.codigo_barras, excluded.valor) then now() else h.mudou_em end;
  drop table pg_temp._hb;

  return (select jsonb_build_object('recebidos', (p->>'total')::integer, 'validos', count(*) filter (where situacao = 'valido'),
                                    'recusados', count(*) filter (where situacao = 'recusado'), 'retirados_agora', v_retirados,
                                    'valor_validos', coalesce(sum(valor) filter (where situacao = 'valido'), 0), 'hub_gerado_em', p->>'gerado_em')
            from public.hub_boletos where org = 'pef');
end;
$fn$;

-- Guarda a resposta da busca anterior e faz a próxima.
create function public.hub_boletos_ciclo()
returns jsonb
language plpgsql security definer set search_path to ''
as $fn$
declare
  v_cfg public.hub_boletos_config; v_chave text; e record; r record; v_resumo jsonb; v_ultimo bigint; v_pedido bigint;
begin
  select * into v_cfg from public.hub_boletos_config;
  if not coalesce(v_cfg.ligado, false) then return jsonb_build_object('desligado', true); end if;
  perform pg_advisory_xact_lock(hashtext('hub_boletos_ciclo'));

  select max(id) into v_ultimo from public.hub_boletos_execucoes;
  for e in select * from public.hub_boletos_execucoes where respondido_em is null order by id loop
    select * into r from net._http_response where id = e.pedido_id;
    if not found then
      if e.enviado_em < now() - interval '4 minutes' then
        update public.hub_boletos_execucoes set respondido_em = now(), ok = false, erro = 'o Hub não respondeu' where id = e.id;
      end if;
    elsif e.id <> v_ultimo then
      update public.hub_boletos_execucoes set respondido_em = now(), ok = false, http = r.status_code, erro = 'resposta antiga, ignorada' where id = e.id;
    elsif r.status_code is distinct from 200 then
      update public.hub_boletos_execucoes set respondido_em = now(), ok = false, http = r.status_code,
             erro = left(coalesce(r.error_msg, r.content, 'sem detalhe'), 300) where id = e.id;
    else
      begin
        v_resumo := public.hub_boletos_aplicar(r.content::jsonb);
        update public.hub_boletos_execucoes set respondido_em = now(), ok = true, http = 200, resumo = v_resumo where id = e.id;
      exception when others then
        update public.hub_boletos_execucoes set respondido_em = now(), ok = false, http = 200, erro = left(sqlerrm, 300) where id = e.id;
      end;
    end if;
  end loop;

  if not exists (select 1 from public.hub_boletos_execucoes where respondido_em is null) then
    select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'hub_boletos_key' limit 1;
    select net.http_post(url := v_cfg.url, body := '{}'::jsonb, timeout_milliseconds := 60000,
                         headers := jsonb_build_object('Content-Type', 'application/json', 'x-api-key', v_chave)) into v_pedido;
    insert into public.hub_boletos_execucoes (pedido_id) values (v_pedido);
  end if;
  return coalesce(v_resumo, jsonb_build_object('buscando', true));
end;
$fn$;

-- O que a tela pode usar: conferido, recente e não vencido.
create view public.v_hub_boletos_validos with (security_invoker = true) as
select org, parcela_id, chave_docfin, sequencia, parcial, numero, fornecedor, fornecedor_doc, valor, linha, codigo_barras,
       vencimento_boleto, vencimento_alvo, vencimento_diverge, confirmado_em
  from public.hub_boletos
 where situacao = 'valido' and confirmado_em > now() - interval '2 hours'
   and vencimento_boleto >= (now() at time zone 'America/Sao_Paulo')::date;
revoke all on public.v_hub_boletos_validos from anon, authenticated;
grant select on public.v_hub_boletos_validos to authenticated;

revoke execute on function public.hub_boletos_aplicar(jsonb) from public, anon, authenticated;
revoke execute on function public.hub_boletos_ciclo()        from public, anon, authenticated;

-- A chave nasce aqui, no cofre do Cashflow. NÃO cole a chave em chat nenhum: copie do Vault direto para o Hub.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'hub_boletos_key', 'Chave da saída de boletos do Financial Hub')
 where not exists (select 1 from vault.secrets where name = 'hub_boletos_key');

select cron.schedule('hub-boletos', '2-59/5 * * * *', $cron$ select public.hub_boletos_ciclo(); $cron$);

select 'Cashflow pronto para receber' as resultado, (select count(*) from vault.secrets where name = 'hub_boletos_key') as chave_criada;
