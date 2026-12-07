-- =====================================================================
-- CT-2 — Espelho dos Contratos do Alvo (PLANO-CONTRATOS.md §4)
-- Projeto: hbtggrbauguukewiknew (Financial Hub).
--
-- Cria objetos NOVOS (prefixo contratos) e mexe em DOIS objetos existentes:
--   · acrescenta 'contratos' ao fim da lista do CHECK sync_runs_job_type_check
--     (as 16 entradas atuais ficam iguais, na mesma ordem);
--   · insere a linha 'sync-contratos' em sync_settings (kill-switch da rotina).
--
-- Rollback:    sql/CT-2-contratos-rollback.sql
-- Conferência: sql/CT-2-contratos-verificar.sql
--
-- Pré-voo obrigatório antes de aplicar (resultado esperado em 04/12/2026):
--   select count(*) from public.compras_pedidos;                         -- ~2.621
--   select count(*) from pg_class
--    where relnamespace = 'public'::regnamespace and relname like 'contrat%'; -- 0
--
-- Aplicar numa transação só (apply_migration). As guardas da seção 0 abortam
-- tudo se o banco não estiver como em 04/12/2026.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Guardas: o banco tem de estar como foi lido em 04/12/2026
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relname like 'contratos%') then
    raise exception 'CT-2: já existe objeto public.contratos* — o CT-2 já foi aplicado (o script não foi feito para reaplicar)';
  end if;
  if exists (select 1 from public.sync_settings where job_name = 'sync-contratos') then
    raise exception 'CT-2: sync_settings já tem a linha sync-contratos';
  end if;
  if (select pg_get_constraintdef(oid) from pg_constraint
       where conname = 'sync_runs_job_type_check' and conrelid = 'public.sync_runs'::regclass)
     is distinct from
     $q$CHECK ((job_type = ANY (ARRAY['requisicoes'::text, 'pedidos'::text, 'bicephalous'::text, 'despesas'::text, 'docfin_despesas'::text, 'nfe'::text, 'intercompany'::text, 'lote'::text, 'produtos'::text, 'laudos'::text, 'reqmat'::text, 'estoque'::text, 'parcelas_pagar'::text, 'nfse_adn'::text, 'nf_saida'::text, 'envio_aprovacao'::text])))$q$
  then
    raise exception 'CT-2: sync_runs_job_type_check mudou desde 04/12/2026 — revisar o script antes de aplicar';
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 1. Funções auxiliares de conversão (formato do Alvo → Postgres)
-- ---------------------------------------------------------------------
-- Data como o Alvo escreveu (dia local), sem converter para UTC.
-- 0001-01-01 e 1900-01-01 são "vazio" no .NET/Alvo → null.
create function public.contratos__dt(p text) returns date
language sql immutable as $$
  select case when p is null or p = '' or left(p, 4) < '1901' then null
              else left(p, 10)::date end
$$;

-- Inteiro tolerante: o Load manda número (11), a tela manda texto ("10").
create function public.contratos__int(p text) returns integer
language sql immutable as $$
  select case when p ~ '^\s*-?\d{1,9}\s*$' then trim(p)::integer end
$$;

-- ---------------------------------------------------------------------
-- 2. Tabelas
-- ---------------------------------------------------------------------
create table public.contratos (
  id                        uuid primary key default gen_random_uuid(),
  codigo_empresa_filial     text not null,
  numero_alvo               text not null,                -- '000000017' (9 dígitos no Alvo)
  numero                    bigint generated always as
                              (case when numero_alvo ~ '^\d{1,18}$' then numero_alvo::bigint end) stored,

  -- LIVRO: o que o Alvo diz
  status                    text,                         -- Proposta | Em Espera | Ativo | Cancelado | …
  contrato_pag_rec          text,                         -- PAG | REC
  codigo_tipo_contrato      text,                         -- '001' = Prestação de Serviço
  data_contrato             date,                         -- Data (dia local)
  codigo_entidade           text,
  moeda_codigo              text,                         -- CodigoIndEconomico ('0000001' = BRL)
  valor_inicial             numeric,
  valor_aditivo             numeric,
  valor_atual               numeric,
  valor_total               numeric,
  inicio_vigencia           date,                         -- DataInicioVigencia
  fim_vigencia              date,                         -- DataFinalVigencia
  prorrogacao_vigencia      date,                         -- DataProrrogacaoVigencia
  tipo_vigencia             text,
  dia_base_pagamento        integer,
  integracao                text,                         -- 'Financeiro por Parcela'
  -- só no detalhe (Load): a lista não traz
  descricao                 text,                         -- Contrato1Object.Nome ("Descrição" na tela)
  objeto                    text,                         -- Observacao ("Objeto" na tela)
  tipo_renovacao            text,
  periodo_vencimento        text,
  codigo_cond_pag           text,
  cadastrado_por            text,                         -- CodigoUsuario

  -- ESPELHO: o que o Hub viu
  payload_lista             jsonb,                        -- linha da lista (GetListForComponents)
  lista_hash                text,
  payload_hash              text,                         -- hash do detalhe atual (o payload fica em contratos_versao)
  versao                    integer not null default 0,   -- 0 = detalhe ainda não lido
  detalhe_status            text not null default 'pendente'
                              check (detalhe_status in ('pendente','carregado','erro','estacionado')),
  tentativas                integer not null default 0,
  proxima_em                timestamptz,
  ultimo_erro               text,
  primeira_leitura_em       timestamptz not null default now(),
  ultima_leitura_lista_em   timestamptz,
  ultima_leitura_detalhe_em timestamptz,
  fora_da_lista_desde       timestamptz,                  -- não veio na última lista COMPLETA
  ausente_desde             timestamptz,                  -- confirmado: fora da lista E Load em branco
  situacao_hub              text generated always as (
                              case when ausente_desde is not null then 'excluido_no_alvo'
                                   else 'no_alvo' end) stored,

  constraint contratos_identidade unique (codigo_empresa_filial, numero_alvo)
);
create index contratos_fila     on public.contratos (detalhe_status, proxima_em);
create index contratos_data     on public.contratos (data_contrato);
create index contratos_vigencia on public.contratos (inicio_vigencia, fim_vigencia);
create index contratos_entidade on public.contratos (codigo_entidade);
create index contratos_numero   on public.contratos (codigo_empresa_filial, numero);

-- Toda versão diferente do detalhe que o Hub já leu. As listas filhas (itens,
-- rateio, parcelas, histórico de aprovação) ficam no payload e são lidas pela
-- RPC de detalhe (CT-5). Medido em 04/12/2026: nenhum campo do Load muda entre
-- leituras sem mudança real, então o hash é do JSON inteiro.
create table public.contratos_versao (
  contrato_id  uuid not null references public.contratos(id) on delete cascade,
  versao       integer not null,
  lido_em      timestamptz not null default now(),
  payload_hash text not null,
  payload_alvo jsonb not null,
  primary key (contrato_id, versao)
);

-- ---------------------------------------------------------------------
-- 3. Cabeçalho. Campos que a lista também traz: aplica só as chaves
--    PRESENTES no JSON. Campos só do detalhe: só quando p_detalhe — a linha
--    da lista traz Contrato1Object com Nome = null, e não pode apagar a
--    descrição que o Load gravou.
-- ---------------------------------------------------------------------
create function public.contratos__aplicar_cabecalho(p_id uuid, j jsonb, p_detalhe boolean) returns void
language sql as $$
  update public.contratos set
    status               = case when j ? 'Status'                  then j->>'Status' else status end,
    contrato_pag_rec     = case when j ? 'ContratoPagRec'          then j->>'ContratoPagRec' else contrato_pag_rec end,
    codigo_tipo_contrato = case when j ? 'CodigoTipoContrato'      then j->>'CodigoTipoContrato' else codigo_tipo_contrato end,
    data_contrato        = case when j ? 'Data'                    then public.contratos__dt(j->>'Data') else data_contrato end,
    codigo_entidade      = case when j ? 'CodigoEntidade'          then j->>'CodigoEntidade' else codigo_entidade end,
    moeda_codigo         = case when j ? 'CodigoIndEconomico'      then j->>'CodigoIndEconomico' else moeda_codigo end,
    valor_inicial        = case when j ? 'ValorInicial'            then (j->>'ValorInicial')::numeric else valor_inicial end,
    valor_aditivo        = case when j ? 'ValorAditivo'            then (j->>'ValorAditivo')::numeric else valor_aditivo end,
    valor_atual          = case when j ? 'ValorAtual'              then (j->>'ValorAtual')::numeric else valor_atual end,
    valor_total          = case when j ? 'ValorTotal'              then (j->>'ValorTotal')::numeric else valor_total end,
    inicio_vigencia      = case when j ? 'DataInicioVigencia'      then public.contratos__dt(j->>'DataInicioVigencia') else inicio_vigencia end,
    fim_vigencia         = case when j ? 'DataFinalVigencia'       then public.contratos__dt(j->>'DataFinalVigencia') else fim_vigencia end,
    prorrogacao_vigencia = case when j ? 'DataProrrogacaoVigencia' then public.contratos__dt(j->>'DataProrrogacaoVigencia') else prorrogacao_vigencia end,
    tipo_vigencia        = case when j ? 'TipoVigencia'            then j->>'TipoVigencia' else tipo_vigencia end,
    dia_base_pagamento   = case when j ? 'DiaBasePagamento'        then public.contratos__int(j->>'DiaBasePagamento') else dia_base_pagamento end,
    integracao           = case when j ? 'Integracao'              then j->>'Integracao' else integracao end,
    descricao            = case when p_detalhe then j->'Contrato1Object'->>'Nome' else descricao end,
    objeto               = case when p_detalhe then j->>'Observacao' else objeto end,
    tipo_renovacao       = case when p_detalhe then j->>'TipoRenovacao' else tipo_renovacao end,
    periodo_vencimento   = case when p_detalhe then j->>'PeriodoVencimento' else periodo_vencimento end,
    codigo_cond_pag      = case when p_detalhe then j->>'CodigoCondPag' else codigo_cond_pag end,
    cadastrado_por       = case when p_detalhe then j->>'CodigoUsuario' else cadastrado_por end
  where id = p_id
$$;

-- ---------------------------------------------------------------------
-- 4. RPC 1 — grava a LISTA COMPLETA (todas as páginas do GetListForComponents).
--    · contrato novo ou com linha diferente → detalhe 'pendente';
--    · contrato que voltou a aparecer → limpa fora_da_lista_desde/ausente_desde;
--    · contrato vivo que NÃO veio → fora_da_lista_desde + 'pendente' (o Load
--      dirá se foi excluído).
--    Anti-wipe: lista vazia é recusada; se mais de max(3, 10% dos vivos)
--    sumirem de uma vez, a lista inteira é recusada (nada gravado), salvo
--    p_aceitar_ausencias = true (uso manual, depois de conferir no Alvo).
-- ---------------------------------------------------------------------
create function public.contratos_registrar_lista(p_linhas jsonb, p_aceitar_ausencias boolean default false)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r jsonb; v_id uuid; v_hash text; v_old text; v_ausente timestamptz;
  v_novos int := 0; v_mudaram int := 0; v_iguais int := 0; v_voltaram int := 0;
  v_vivos int; v_sumiram int; v_limite int; v_fora int;
  v_filiais text[];
begin
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array' then
    raise exception 'p_linhas deve ser um array JSON com a lista COMPLETA do Alvo';
  end if;
  if jsonb_array_length(p_linhas) = 0 then
    raise exception 'lista vazia recusada (anti-wipe)';
  end if;
  if exists (select 1 from jsonb_array_elements(p_linhas) x
              where coalesce(x->>'CodigoEmpresaFilial', '') = '' or coalesce(x->>'Numero', '') = '') then
    raise exception 'linha da lista sem CodigoEmpresaFilial ou Numero';
  end if;

  select array_agg(distinct x->>'CodigoEmpresaFilial') into v_filiais from jsonb_array_elements(p_linhas) x;

  -- anti-wipe: quantos contratos vivos (e ainda não marcados) sumiriam agora
  select count(*) into v_vivos from contratos c
   where c.ausente_desde is null and c.codigo_empresa_filial = any (v_filiais);
  select count(*) into v_sumiram from contratos c
   where c.ausente_desde is null and c.fora_da_lista_desde is null
     and c.codigo_empresa_filial = any (v_filiais)
     and not exists (select 1 from jsonb_array_elements(p_linhas) x
                      where x->>'CodigoEmpresaFilial' = c.codigo_empresa_filial
                        and x->>'Numero' = c.numero_alvo);
  v_limite := greatest(3, ceil(v_vivos * 0.10)::int);
  if v_sumiram > v_limite and not p_aceitar_ausencias then
    raise exception 'lista recusada (anti-wipe): % contratos vivos não vieram (limite %). Lista incompleta? Conferir no Alvo antes de aceitar.',
      v_sumiram, v_limite;
  end if;

  for r in select x from jsonb_array_elements(p_linhas) x loop
    v_hash := md5(r::text);
    v_id := null;

    insert into contratos (codigo_empresa_filial, numero_alvo, payload_lista, lista_hash, ultima_leitura_lista_em)
    values (r->>'CodigoEmpresaFilial', r->>'Numero', r, v_hash, now())
    on conflict on constraint contratos_identidade do nothing
    returning id into v_id;

    if v_id is not null then
      v_novos := v_novos + 1;
    else
      select id, lista_hash, ausente_desde into v_id, v_old, v_ausente
        from contratos
       where codigo_empresa_filial = r->>'CodigoEmpresaFilial' and numero_alvo = r->>'Numero'
         for update;
      if v_ausente is not null then
        v_voltaram := v_voltaram + 1;
      end if;
      if v_old is distinct from v_hash or v_ausente is not null then
        update contratos
           set payload_lista = r, lista_hash = v_hash, detalhe_status = 'pendente',
               tentativas = 0, proxima_em = null, ultimo_erro = null
         where id = v_id;
        if v_old is distinct from v_hash then
          v_mudaram := v_mudaram + 1;
        end if;
      else
        v_iguais := v_iguais + 1;
      end if;
      update contratos
         set ultima_leitura_lista_em = now(), fora_da_lista_desde = null, ausente_desde = null
       where id = v_id;
    end if;

    perform contratos__aplicar_cabecalho(v_id, r, false);
  end loop;

  update contratos c
     set fora_da_lista_desde = coalesce(c.fora_da_lista_desde, now()),
         detalhe_status = 'pendente', tentativas = 0, proxima_em = null, ultimo_erro = null
   where c.ausente_desde is null
     and c.codigo_empresa_filial = any (v_filiais)
     and not exists (select 1 from jsonb_array_elements(p_linhas) x
                      where x->>'CodigoEmpresaFilial' = c.codigo_empresa_filial
                        and x->>'Numero' = c.numero_alvo);
  get diagnostics v_fora = row_count;

  return jsonb_build_object('linhas', jsonb_array_length(p_linhas), 'novos', v_novos,
                            'mudaram', v_mudaram, 'iguais', v_iguais, 'voltaram', v_voltaram,
                            'fora_da_lista', v_fora);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. RPC 2 — grava o DETALHE (Contrato/Load com loadChild=All&loadOneToOne=All).
--    Três respostas possíveis do Alvo (medidas em 04/12/2026):
--    · contrato: Numero preenchido e igual ao pedido → grava (versão nova só
--      se o hash mudou);
--    · objeto EM BRANCO (Numero = '', HTTP 200): o Alvo não achou. Só vira
--      exclusão se o contrato TAMBÉM saiu da lista (fora_da_lista_desde);
--      senão é contradição → erro, nada marcado;
--    · erro (ex.: BrokenRulesException "Default_CommandTimeout", sem a chave
--      Numero) → erro; a rotina chama contratos_registrar_falha.
-- ---------------------------------------------------------------------
create function public.contratos_gravar_detalhe(p_id uuid, p_payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v contratos%rowtype;
  v_hash text;
begin
  select * into v from contratos where id = p_id for update;
  if not found then
    raise exception 'contrato % não existe no espelho', p_id;
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'resposta do Alvo não é um objeto JSON (contrato %)', v.numero_alvo;
  end if;
  if not (p_payload ? 'Numero') then
    raise exception 'resposta do Alvo sem contrato (contrato %): %', v.numero_alvo,
      coalesce(p_payload->>'Message', left(p_payload::text, 300));
  end if;

  if coalesce(p_payload->>'Numero', '') = '' then
    if v.fora_da_lista_desde is null then
      raise exception 'Load em branco para o contrato %, que está na lista do Alvo — exclusão NÃO marcada', v.numero_alvo;
    end if;
    update contratos
       set ausente_desde = coalesce(ausente_desde, now()), detalhe_status = 'carregado',
           tentativas = 0, proxima_em = null, ultimo_erro = null, ultima_leitura_detalhe_em = now()
     where id = p_id;
    return jsonb_build_object('resultado', 'ausente', 'versao', v.versao);
  end if;

  if p_payload->>'CodigoEmpresaFilial' is distinct from v.codigo_empresa_filial
     or p_payload->>'Numero' is distinct from v.numero_alvo then
    raise exception 'o detalhe recebido (% %) não é do contrato % %',
      p_payload->>'CodigoEmpresaFilial', p_payload->>'Numero', v.codigo_empresa_filial, v.numero_alvo;
  end if;

  v_hash := md5(p_payload::text);

  if v.payload_hash is distinct from v_hash then
    insert into contratos_versao (contrato_id, versao, payload_hash, payload_alvo)
    values (p_id, v.versao + 1, v_hash, p_payload);
    update contratos set payload_hash = v_hash, versao = v.versao + 1 where id = p_id;
    perform contratos__aplicar_cabecalho(p_id, p_payload, true);
  end if;

  update contratos
     set ausente_desde = null, detalhe_status = 'carregado', tentativas = 0, proxima_em = null,
         ultimo_erro = null, ultima_leitura_detalhe_em = now()
   where id = p_id;

  return jsonb_build_object(
    'resultado', case when v.payload_hash is distinct from v_hash then 'nova_versao' else 'sem_mudanca' end,
    'versao',    case when v.payload_hash is distinct from v_hash then v.versao + 1 else v.versao end);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. RPC 3 — falha ao ler o detalhe: espera 15 min, 1 h, 6 h, 24 h;
--    na 5ª tentativa o contrato fica 'estacionado' (régua do nf_saida).
-- ---------------------------------------------------------------------
create function public.contratos_registrar_falha(p_id uuid, p_erro text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_t int; v_s text;
begin
  update contratos
     set tentativas     = tentativas + 1,
         ultimo_erro    = left(coalesce(p_erro, '(sem mensagem)'), 2000),
         detalhe_status = case when tentativas + 1 >= 5 then 'estacionado' else 'erro' end,
         proxima_em     = now() + case tentativas + 1 when 1 then interval '15 minutes'
                                                      when 2 then interval '1 hour'
                                                      when 3 then interval '6 hours'
                                                      else interval '24 hours' end
   where id = p_id
  returning tentativas, detalhe_status into v_t, v_s;
  if not found then
    raise exception 'contrato % não existe no espelho', p_id;
  end if;
  return jsonb_build_object('tentativas', v_t, 'detalhe_status', v_s);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Registro da rotina: tipo em sync_runs + kill-switch em sync_settings.
--    Sem agendamento: o cron é o CT-7, só com ordem do Pedro.
-- ---------------------------------------------------------------------
alter table public.sync_runs drop constraint sync_runs_job_type_check;
alter table public.sync_runs add constraint sync_runs_job_type_check
  check (job_type = any (array[
    'requisicoes'::text, 'pedidos'::text, 'bicephalous'::text, 'despesas'::text,
    'docfin_despesas'::text, 'nfe'::text, 'intercompany'::text, 'lote'::text,
    'produtos'::text, 'laudos'::text, 'reqmat'::text, 'estoque'::text,
    'parcelas_pagar'::text, 'nfse_adn'::text, 'nf_saida'::text, 'envio_aprovacao'::text,
    'contratos'::text]));

insert into public.sync_settings (job_name, enabled, schedule_cron)
values ('sync-contratos', true, 'sem agendamento — CT-7 (só com ordem do Pedro); evitar o minuto :20 (rotina de Vendas)');

-- ---------------------------------------------------------------------
-- 8. Segurança
--    Tabelas: RLS ligado; leitura direta só admin; escrita só service_role
--    (Edge), que ignora RLS. Usuários leem pelas RPCs do CT-5.
--    Funções: o default do schema concede EXECUTE a anon/authenticated
--    NOMINALMENTE — revogar com a assinatura completa (CLAUDE.md).
-- ---------------------------------------------------------------------
alter table public.contratos        enable row level security;
alter table public.contratos_versao enable row level security;

create policy contratos_admin_select        on public.contratos        for select to authenticated using (_is_admin());
create policy contratos_versao_admin_select on public.contratos_versao for select to authenticated using (_is_admin());

revoke all on public.contratos, public.contratos_versao from anon;
revoke insert, update, delete, truncate, references, trigger
    on public.contratos, public.contratos_versao
  from authenticated;

revoke execute on function public.contratos__dt(text)                            from public, anon, authenticated;
revoke execute on function public.contratos__int(text)                           from public, anon, authenticated;
revoke execute on function public.contratos__aplicar_cabecalho(uuid, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.contratos_registrar_lista(jsonb, boolean)      from public, anon, authenticated;
revoke execute on function public.contratos_gravar_detalhe(uuid, jsonb)          from public, anon, authenticated;
revoke execute on function public.contratos_registrar_falha(uuid, text)          from public, anon, authenticated;
grant  execute on function public.contratos_registrar_lista(jsonb, boolean)      to service_role;
grant  execute on function public.contratos_gravar_detalhe(uuid, jsonb)          to service_role;
grant  execute on function public.contratos_registrar_falha(uuid, text)          to service_role;
