-- =====================================================================
-- NFSE-B1 — Leitura automática da linha digitável do boleto (NFS-e e NF-e)
-- Projeto: hbtggrbauguukewiknew. OK do Pedro em 29/12/2026: "Posso criar a tabela boleto_leitura no banco do Hub e ligar
-- a leitura automática, começando pelos 101 boletos já anexados?" → "Sim, faça".
-- Por quê: a leitura (Edge nfse-ler-boleto) só acontecia no clique e não ficava guardada em lugar nenhum.
-- Este arquivo cria:
--   (1) boleto_leitura_controle — 1 linha por anexo de boleto: situação da leitura, tentativas, custo;
--   (2) boleto_leitura          — 1 linha por boleto lido (um PDF pode ter vários: uma parcela em cada);
--   (3) funções da Edge (só service role): reservar, gravar, falhou, fila;
--   (4) boleto_leitura_da_nota  — a tela lê por aqui (gate de Notas Fiscais / Notas de Serviço);
--   (5) call_boleto_leitura_cron — repescagem; e o interruptor 'boleto-leitura' no sync_settings (nasce DESLIGADO).
-- O gatilho ao anexar e o agendamento ficam no NFSE-B1-boleto-leitura-ligar.sql (depois do teste com 1 boleto).
-- Não altera nfe_anexo, nfse_anexo nem as pastas. Não fala com o Alvo.
-- Rollback: NFSE-B1-boleto-leitura-rollback.sql.
-- =====================================================================

do $guarda$
begin
  if (select count(*) from public.compras_pedidos) < 2000 then
    raise exception 'Fingerprint: não parece o Financial Hub';
  end if;
  if to_regclass('public.boleto_leitura') is not null or to_regclass('public.boleto_leitura_controle') is not null then
    raise exception 'boleto_leitura já existe — conferir antes de aplicar';
  end if;
  if exists (select 1 from public.sync_settings where job_name = 'boleto-leitura') then
    raise exception 'sync_settings boleto-leitura já existe — conferir antes de aplicar';
  end if;
end $guarda$;

-- ─── (1) Controle por anexo ──────────────────────────────────────────
create table public.boleto_leitura_controle (
  anexo_id        uuid        primary key,
  origem          text        not null check (origem in ('nfe', 'nfse')),
  chave_acesso    text        not null,
  status          text        not null default 'pendente'
                              check (status in ('pendente', 'lendo', 'lida', 'sem_boleto', 'falha')),
  tentativas      integer     not null default 0,
  proxima_em      timestamptz,
  lendo_desde     timestamptz,
  lido_em         timestamptz,
  lido_por        text        check (lido_por in ('automatico', 'repescagem', 'botao', 'manual')),
  qtd_boletos     integer     not null default 0,
  todas_perfeitas boolean,
  prestador_doc   text,
  uso             jsonb,
  versao          text,
  ultimo_erro     text,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now()
);
create index boleto_leitura_controle_chave_idx on public.boleto_leitura_controle (origem, chave_acesso);

comment on table public.boleto_leitura_controle is
  'NFSE-B1: situação da leitura de cada PDF de boleto anexado (nfe_anexo / nfse_anexo, pelo id). Escrita só pela Edge '
  'nfse-ler-boleto (service role). 5 falhas = estacionado: só o botão "Ler de novo" tenta outra vez.';

-- ─── (2) Um registro por boleto lido ─────────────────────────────────
create table public.boleto_leitura (
  id                   uuid        primary key default gen_random_uuid(),
  anexo_id             uuid        not null references public.boleto_leitura_controle (anexo_id) on delete cascade,
  origem               text        not null check (origem in ('nfe', 'nfse')),
  chave_acesso         text        not null,
  ordem                integer     not null,
  linha_digitavel      text        not null check (linha_digitavel ~ '^[0-9]+$'),
  linha_formatada      text,
  codigo_barras        text,
  tipo                 text,
  banco                text,
  valor                numeric(15, 2),
  vencimento           date,
  beneficiario_nome    text,
  beneficiario_doc     text,
  pagador_doc          text,
  nosso_numero         text,
  numero_documento     text,
  pix_copia_cola       text,
  confere_digitos      boolean     not null,
  confere_valor        boolean,
  confere_vencimento   boolean,
  confere_pagador      boolean,
  confere_beneficiario text,
  linha_perfeita       boolean     not null,
  -- Só a linha liberada pode seguir sozinha para outro sistema: perfeita + pagador P&F + beneficiário = fornecedor.
  liberada             boolean     not null generated always as (
                         linha_perfeita and coalesce(confere_pagador, false)
                         and coalesce(confere_beneficiario in ('igual_prestador', 'mesma_raiz'), false)) stored,
  dados                jsonb       not null,
  lido_em              timestamptz not null default now(),
  unique (anexo_id, linha_digitavel)
);
create index boleto_leitura_chave_idx on public.boleto_leitura (origem, chave_acesso);
create index boleto_leitura_linha_idx on public.boleto_leitura (linha_digitavel);

comment on table public.boleto_leitura is
  'NFSE-B1: linha digitável de cada boleto anexado, lida pela IA e conferida por regra (boleto.ts). Um PDF pode ter vários '
  'boletos. Valor e vencimento são os da própria linha (na arrecadação, o vencimento é o impresso). Reler substitui.';
comment on column public.boleto_leitura.liberada is
  'Perfeita E pagador = P&F E beneficiário = fornecedor da nota (CNPJ igual ou mesma raiz). O que não for liberado é para '
  'uma pessoa revisar: linha_perfeita sozinha NÃO olha o beneficiário.';

alter table public.boleto_leitura_controle enable row level security;
alter table public.boleto_leitura          enable row level security;
revoke all on table public.boleto_leitura_controle from anon, authenticated, klaus_readonly;
revoke all on table public.boleto_leitura          from anon, authenticated, klaus_readonly;

insert into public.sync_settings (job_name, enabled, schedule_cron, paused_reason)
values ('boleto-leitura', false, 'ao anexar o boleto + repescagem a cada 5 min', 'NFSE-B1: aguardando o teste com 1 boleto');

-- ─── (3) Funções da Edge (só service role) ───────────────────────────

-- Fila: boletos ativos ainda sem leitura, ou com falha cuja espera já passou.
create function public.boleto_leitura_fila(p_max integer default 12)
returns table (origem text, anexo_id uuid)
language sql stable set search_path to 'public'
as $fn$
  with ativos as (
    select 'nfe'::text as origem, a.id, a.enviado_em from public.nfe_anexo a
     where a.tipo = 'boleto' and a.removido_em is null and a.substituido_em is null
    union all
    select 'nfse'::text, a.id, a.enviado_em from public.nfse_anexo a
     where a.tipo = 'boleto' and a.removido_em is null and a.substituido_em is null
  )
  select x.origem, x.id
    from ativos x
    left join public.boleto_leitura_controle c on c.anexo_id = x.id
   where c.anexo_id is null
      or c.status = 'pendente'
      or (c.status = 'falha' and c.tentativas < 5 and coalesce(c.proxima_em, now()) <= now())
      or (c.status = 'lendo' and c.tentativas < 5 and c.lendo_desde < now() - interval '4 minutes')
   order by x.enviado_em desc
   limit greatest(1, least(coalesce(p_max, 12), 30));
$fn$;

-- Reserva o anexo para uma leitura só (o gatilho e a repescagem não leem — nem pagam — o mesmo PDF duas vezes).
create function public.boleto_leitura_reservar(p_origem text, p_anexo_id uuid, p_lido_por text)
returns jsonb
language plpgsql set search_path to 'public'
as $fn$
declare
  v_chave  text;
  v_forcar boolean := p_lido_por in ('botao', 'manual');
begin
  if p_origem = 'nfe' then
    select a.chave_acesso into v_chave from public.nfe_anexo a
     where a.id = p_anexo_id and a.tipo = 'boleto' and a.removido_em is null and a.substituido_em is null;
  elsif p_origem = 'nfse' then
    select a.chave_acesso into v_chave from public.nfse_anexo a
     where a.id = p_anexo_id and a.tipo = 'boleto' and a.removido_em is null and a.substituido_em is null;
  end if;
  if v_chave is null then
    return jsonb_build_object('reservado', false, 'motivo', 'anexo_inativo');
  end if;

  insert into public.boleto_leitura_controle (anexo_id, origem, chave_acesso)
  values (p_anexo_id, p_origem, v_chave)
  on conflict (anexo_id) do nothing;

  update public.boleto_leitura_controle c
     set status = 'lendo', lendo_desde = now(), lido_por = p_lido_por, atualizado_em = now(),
         tentativas = case when v_forcar then 1 else c.tentativas + 1 end
   where c.anexo_id = p_anexo_id
     and case
           when c.status = 'lendo' and c.lendo_desde >= now() - interval '4 minutes' then false
           when v_forcar then true
           when c.status = 'pendente' then true
           when c.status = 'falha' then c.tentativas < 5 and coalesce(c.proxima_em, now()) <= now()
           when c.status = 'lendo' then c.tentativas < 5
           else false
         end;
  if found then
    return jsonb_build_object('reservado', true);
  end if;
  return (select jsonb_build_object('reservado', false, 'motivo', case when c.status = 'lendo' then 'em_leitura' else c.status end)
            from public.boleto_leitura_controle c where c.anexo_id = p_anexo_id);
end;
$fn$;

-- Grava a leitura inteira do anexo (substitui a anterior), numa transação só.
create function public.boleto_leitura_gravar(p_anexo_id uuid, p_leitura jsonb)
returns integer
language plpgsql set search_path to 'public'
as $fn$
declare
  v_ctl public.boleto_leitura_controle;
  v_qtd integer;
begin
  select * into v_ctl from public.boleto_leitura_controle where anexo_id = p_anexo_id for update;
  if not found then
    raise exception 'Leitura sem reserva: %', p_anexo_id;
  end if;

  delete from public.boleto_leitura where anexo_id = p_anexo_id;

  insert into public.boleto_leitura (
    anexo_id, origem, chave_acesso, ordem, linha_digitavel, linha_formatada, codigo_barras, tipo, banco, valor, vencimento,
    beneficiario_nome, beneficiario_doc, pagador_doc, nosso_numero, numero_documento, pix_copia_cola,
    confere_digitos, confere_valor, confere_vencimento, confere_pagador, confere_beneficiario, linha_perfeita, dados)
  select p_anexo_id, v_ctl.origem, v_ctl.chave_acesso, e.n::integer,
         e.b->'conferencia'->>'linha',
         e.b->'conferencia'->>'linha_formatada',
         e.b->'conferencia'->>'codigo_barras',
         e.b->'conferencia'->>'tipo',
         e.b->'conferencia'->>'banco',
         coalesce((e.b->'conferencia'->>'valor')::numeric, (e.b->'lido'->>'valor_documento')::numeric),
         coalesce((e.b->'conferencia'->>'vencimento')::date,
                  case when e.b->'lido'->>'vencimento' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$'
                       then to_date(e.b->'lido'->>'vencimento', 'YYYY-MM-DD') end),
         nullif(btrim(e.b->'lido'->>'beneficiario_nome'), ''),
         nullif(regexp_replace(coalesce(e.b->'lido'->>'beneficiario_cnpj', ''), '\D', '', 'g'), ''),
         nullif(regexp_replace(coalesce(e.b->'lido'->>'pagador_cnpj', ''), '\D', '', 'g'), ''),
         nullif(btrim(e.b->'lido'->>'nosso_numero'), ''),
         nullif(btrim(e.b->'lido'->>'numero_documento'), ''),
         nullif(btrim(e.b->'lido'->>'pix_copia_e_cola'), ''),
         coalesce((e.b->'conferencia'->>'valida')::boolean, false),
         (e.b->'confere'->>'valor')::boolean,
         (e.b->'confere'->>'vencimento')::boolean,
         (e.b->'confere'->>'pagador_pf')::boolean,
         e.b->'confere'->>'beneficiario',
         coalesce((e.b->>'perfeita')::boolean, false),
         e.b
    from jsonb_array_elements(coalesce(p_leitura->'boletos', '[]'::jsonb)) with ordinality as e(b, n);
  get diagnostics v_qtd = row_count;

  update public.boleto_leitura_controle
     set status = case when v_qtd > 0 then 'lida' else 'sem_boleto' end,
         qtd_boletos = v_qtd,
         todas_perfeitas = case when v_qtd > 0 then (p_leitura->>'todas_perfeitas')::boolean end,
         prestador_doc = p_leitura->>'prestador_doc',
         uso = p_leitura->'uso',
         versao = p_leitura->>'versao',
         lido_em = now(), lendo_desde = null, proxima_em = null, ultimo_erro = null, atualizado_em = now()
   where anexo_id = p_anexo_id;
  return v_qtd;
end;
$fn$;

-- Falha: espera crescente (5 min, 30 min, 2 h, 12 h) e, na 5ª, estaciona. Se já havia leitura guardada, ela continua valendo.
create function public.boleto_leitura_falhou(p_anexo_id uuid, p_erro text)
returns void
language sql set search_path to 'public'
as $fn$
  update public.boleto_leitura_controle c
     set status = case when c.lido_em is null then 'falha' when c.qtd_boletos > 0 then 'lida' else 'sem_boleto' end,
         proxima_em = case when c.lido_em is null and c.tentativas < 5
                           then now() + (array['5 minutes', '30 minutes', '2 hours', '12 hours'])[greatest(1, c.tentativas)]::interval end,
         lendo_desde = null, ultimo_erro = left(p_erro, 500), atualizado_em = now()
   where c.anexo_id = p_anexo_id;
$fn$;

-- ─── (4) A tela lê por aqui ──────────────────────────────────────────
create function public.boleto_leitura_da_nota(p_origem text, p_chave text)
returns jsonb
language plpgsql stable security definer set search_path to 'public', 'auth'
as $fn$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '42501';
  end if;
  if p_origem = 'nfe' then
    if not public.nfe_pode_acessar() then
      raise exception 'Sem permissão de Notas Fiscais' using errcode = '42501';
    end if;
  elsif p_origem = 'nfse' then
    if not public.nfse_pode_acessar() then
      raise exception 'Sem permissão de Notas de Serviço' using errcode = '42501';
    end if;
  else
    raise exception 'Origem inválida';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'anexo_id', c.anexo_id, 'status', c.status, 'lido_em', c.lido_em, 'lido_por', c.lido_por,
             'tentativas', c.tentativas, 'ultimo_erro', c.ultimo_erro,
             'leitura', case when c.lido_em is not null then jsonb_build_object(
               'versao', c.versao, 'todas_perfeitas', coalesce(c.todas_perfeitas, false), 'prestador_doc', c.prestador_doc,
               'uso', c.uso,
               'boletos', coalesce((select jsonb_agg(b.dados order by b.ordem) from public.boleto_leitura b
                                     where b.anexo_id = c.anexo_id), '[]'::jsonb)) end))
      from public.boleto_leitura_controle c
     where c.origem = p_origem and c.chave_acesso = p_chave
       and (exists (select 1 from public.nfe_anexo a where p_origem = 'nfe' and a.id = c.anexo_id
                     and a.removido_em is null and a.substituido_em is null)
         or exists (select 1 from public.nfse_anexo a where p_origem = 'nfse' and a.id = c.anexo_id
                     and a.removido_em is null and a.substituido_em is null))), '[]'::jsonb);
end;
$fn$;

-- ─── (5) Repescagem ──────────────────────────────────────────────────
create function public.call_boleto_leitura_cron(p_max integer default 12)
returns bigint
language plpgsql security definer set search_path to 'public', 'vault'
as $fn$
declare
  v_secret     text;
  v_request_id bigint;
begin
  if not exists (select 1 from public.sync_settings where job_name = 'boleto-leitura' and enabled) then
    return null;
  end if;
  -- Fila vazia: não chama a função.
  if not exists (select 1 from public.boleto_leitura_fila(1)) then
    return null;
  end if;
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'sync_compras_cron_secret' limit 1;
  if v_secret is null then
    raise exception 'Secret sync_compras_cron_secret não encontrado no Vault';
  end if;
  select net.http_post(
    url := 'https://hbtggrbauguukewiknew.supabase.co/functions/v1/nfse-ler-boleto',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := jsonb_build_object('acao', 'fila', 'max', p_max),
    timeout_milliseconds := 150000
  ) into v_request_id;
  return v_request_id;
end;
$fn$;

-- ─── Permissões: função nova nasce aberta a anon/authenticated neste projeto ──
revoke execute on function public.boleto_leitura_fila(integer)                    from public, anon, authenticated;
revoke execute on function public.boleto_leitura_reservar(text, uuid, text)       from public, anon, authenticated;
revoke execute on function public.boleto_leitura_gravar(uuid, jsonb)              from public, anon, authenticated;
revoke execute on function public.boleto_leitura_falhou(uuid, text)               from public, anon, authenticated;
revoke execute on function public.call_boleto_leitura_cron(integer)               from public, anon, authenticated;
revoke execute on function public.boleto_leitura_da_nota(text, text)              from public, anon;
grant  execute on function public.boleto_leitura_fila(integer)                    to service_role;
grant  execute on function public.boleto_leitura_reservar(text, uuid, text)       to service_role;
grant  execute on function public.boleto_leitura_gravar(uuid, jsonb)              to service_role;
grant  execute on function public.boleto_leitura_falhou(uuid, text)               to service_role;
grant  execute on function public.boleto_leitura_da_nota(text, text)              to authenticated;
