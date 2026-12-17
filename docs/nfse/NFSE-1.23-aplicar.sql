-- =====================================================================
-- NFSE-1.23 — parte A (estrutura): detalhe do lançamento no Hub
-- Colunas novas em rastreio_nf + tabelas rastreio_nf_item e rastreio_nf_rateio.
-- Aplicar ANTES do deploy da Edge sync-parcelas-pagar-cron v11 (a v10 não grava nada disso,
-- então a estrutura nova não afeta a v10). Prompt: docs/nfse/NFSE-1.23-PROMPT.md
-- Rollback: docs/nfse/NFSE-1.23-rollback.sql
-- =====================================================================
begin;
set local lock_timeout = '5s';      -- o job 34 grava em rastreio_nf a cada 3 min
set local statement_timeout = '60s';

-- ── Pré-voo ──────────────────────────────────────────────────────────
do $$
begin
  if (select count(*) from public.compras_pedidos) < 2500 then
    raise exception 'pré-voo: compras_pedidos com menos de 2.500 linhas — banco errado?';
  end if;
  if to_regclass('public.rastreio_nf') is null or to_regclass('public.nfse_adn_doc') is null
     or to_regclass('public.rastreio_nf_pedido') is null then
    raise exception 'pré-voo: objetos do Financial Hub ausentes — banco errado?';
  end if;
  if to_regclass('public.rastreio_nf_item') is not null or to_regclass('public.rastreio_nf_rateio') is not null
     or exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'rastreio_nf' and column_name = 'detalhe_em') then
    raise exception 'pré-voo: NFSE-1.23 parte A já aplicada';
  end if;
end $$;

-- ── 1. Colunas novas em rastreio_nf (todas anuláveis; nada existente muda) ──
alter table public.rastreio_nf
  add column codigo_cond_pag      text,
  add column codigo_tipo_pag_rec  text,
  add column codigo_usuario       text,
  add column integrado_financeiro text,
  add column observacao           text,
  add column qtd_anexos           integer,
  add column detalhe_em           timestamptz;

comment on column public.rastreio_nf.codigo_cond_pag is 'NFSE-1.23: MovEstq.CodigoCondPag (condição de pagamento do lançamento).';
comment on column public.rastreio_nf.codigo_tipo_pag_rec is 'NFSE-1.23: MovEstq.CodigoTipoPagRec.';
comment on column public.rastreio_nf.codigo_usuario is 'NFSE-1.23: MovEstq.CodigoUsuario (quem lançou no Alvo).';
comment on column public.rastreio_nf.integrado_financeiro is 'NFSE-1.23: MovEstq.IntegradoFinanceiro (Sim/Não).';
comment on column public.rastreio_nf.observacao is 'NFSE-1.23: MovEstq.Observacao (até 500 caracteres).';
comment on column public.rastreio_nf.qtd_anexos is 'NFSE-1.23: quantidade de arquivos em MovEstqArquivoChildList.';
comment on column public.rastreio_nf.detalhe_em is
  'NFSE-1.23: quando itens (rastreio_nf_item) e rateio (rastreio_nf_rateio) desta NF foram gravados pela Edge sync-parcelas-pagar-cron (v11+). Nulo = ainda não: a releitura do passo B2 pega (status ok).';

-- ── 2. Itens do lançamento ───────────────────────────────────────────
create table public.rastreio_nf_item (
  codigo_empresa_filial text        not null default '1.01',
  chave_movestq         bigint      not null,
  sequencia             integer     not null,
  codigo_produto        text,
  nome_produto          text,
  item_servico          text,
  codigo_nat_operacao   text,
  codigo_tribut_a       text,
  codigo_tribut_b       text,
  config_pis            text,
  config_cofins         text,
  codigo_clas_fiscal    text,
  codigo_ncm            text,
  quantidade            numeric,
  valor_produto         numeric,
  pedido_numero         text,
  pedido_sequencia      integer,
  carregado_em          timestamptz not null default now(),
  primary key (codigo_empresa_filial, chave_movestq, sequencia)
);
comment on table public.rastreio_nf_item is
  'NFSE-1.23: itens de cada lançamento (MovEstq.ItemMovEstqChildList), gravados pelo passo B2 da Edge sync-parcelas-pagar-cron (v11+). Linhas de NF com rastreio_nf.status <> ''ok'' ficam como histórico: filtrar pelo status.';
create index rastreio_nf_item_produto_idx on public.rastreio_nf_item (codigo_produto);

-- ── 3. Rateio classe × centro de custo ───────────────────────────────
create table public.rastreio_nf_rateio (
  codigo_empresa_filial text        not null default '1.01',
  chave_movestq         bigint      not null,
  ordem_classe          integer     not null,
  ordem_rateio          integer     not null,
  codigo_classe         text,
  valor_classe          numeric,
  percentual_classe     numeric,
  codigo_centro_ctrl    text,
  percentual            numeric,
  valor                 numeric,
  carregado_em          timestamptz not null default now(),
  primary key (codigo_empresa_filial, chave_movestq, ordem_classe, ordem_rateio)
);
comment on table public.rastreio_nf_rateio is
  'NFSE-1.23: rateio de cada lançamento (MovEstqClasseRecDespChildList[].RateioMovEstqChildList[]), uma linha por classe × centro de custo; classe sem centro de custo = ordem_rateio 0 e CC nulo. Gravado pelo passo B2 da Edge sync-parcelas-pagar-cron (v11+). Filtrar por rastreio_nf.status = ''ok''.';
create index rastreio_nf_rateio_classe_idx on public.rastreio_nf_rateio (codigo_classe);
create index rastreio_nf_rateio_cc_idx on public.rastreio_nf_rateio (codigo_centro_ctrl);

-- Releitura dos antigos: a Edge e a porta do job 34 procuram ok sem detalhe, da maior chave para a menor.
create index rastreio_nf_sem_detalhe_idx on public.rastreio_nf (chave_movestq desc)
  where status = 'ok' and detalhe_em is null;

-- ── 4. Acesso: igual ao de rastreio_nf (medido em 17/12/2026) ────────
-- O default do schema dá ALL a anon e authenticated em tabela nova: revogar e conceder só o que a rastreio_nf tem.
alter table public.rastreio_nf_item enable row level security;
alter table public.rastreio_nf_rateio enable row level security;
revoke all on public.rastreio_nf_item, public.rastreio_nf_rateio from public, anon, authenticated;
grant all on public.rastreio_nf_item, public.rastreio_nf_rateio to service_role;
grant select on public.rastreio_nf_item, public.rastreio_nf_rateio to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'klaus_readonly') then
    execute 'grant select on public.rastreio_nf_item, public.rastreio_nf_rateio to klaus_readonly';
  end if;
end $$;
create policy rastreio_nf_item_admin_select on public.rastreio_nf_item
  for select to authenticated using (public._is_admin());
create policy rastreio_nf_rateio_admin_select on public.rastreio_nf_rateio
  for select to authenticated using (public._is_admin());

-- ── 5. Autoteste (linha sintética, desfeita) e conferência de acesso ──
savepoint autoteste;
insert into public.rastreio_nf_item (chave_movestq, sequencia, codigo_produto) values (-1, 1, 'TESTE');
insert into public.rastreio_nf_rateio (chave_movestq, ordem_classe, ordem_rateio, codigo_classe, codigo_centro_ctrl, percentual, valor)
values (-1, 1, 1, '00.00', '00000', 100, 1);
do $$ begin
  if (select count(*) from public.rastreio_nf_item where chave_movestq = -1) <> 1
     or (select count(*) from public.rastreio_nf_rateio where chave_movestq = -1) <> 1 then
    raise exception 'autoteste: gravação falhou';
  end if;
end $$;
rollback to savepoint autoteste;

do $$ begin
  if has_table_privilege('anon', 'public.rastreio_nf_item', 'select')
     or has_table_privilege('anon', 'public.rastreio_nf_rateio', 'select') then
    raise exception 'conferência: anon tem acesso às tabelas novas';
  end if;
  if has_table_privilege('authenticated', 'public.rastreio_nf_item', 'insert')
     or has_table_privilege('authenticated', 'public.rastreio_nf_rateio', 'insert') then
    raise exception 'conferência: authenticated pode gravar nas tabelas novas';
  end if;
  if not has_table_privilege('service_role', 'public.rastreio_nf_item', 'insert')
     or not has_table_privilege('service_role', 'public.rastreio_nf_rateio', 'delete') then
    raise exception 'conferência: service_role sem gravação (a Edge precisa)';
  end if;
  if (select count(*) from public.rastreio_nf_item) <> 0 or (select count(*) from public.rastreio_nf_rateio) <> 0 then
    raise exception 'conferência: o autoteste deixou linha';
  end if;
end $$;

commit;
